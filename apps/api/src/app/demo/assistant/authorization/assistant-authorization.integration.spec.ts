import type { NestExpressApplication } from '@nestjs/platform-express';
import type { PrismaService } from '@trame/api/database';
import { FixedClock } from '@trame/platform/clock';
import { assistantAuthorizationV1 } from '@trame/shared/contracts';
import request from 'supertest';
import {
  AssistantClient,
  CLAUDE_CODE,
  HOSTED_CLAUDE,
  ISSUER,
  MCP_URL,
  type Tokens,
} from '../../../../testing/assistant-client';
import { DEMO_TEST_ORIGIN as ORIGIN, DemoTestApp } from '../../../../testing/demo-app';
import { PurgeDemos } from '../../access/purge-demos';

const START = '2026-12-24T10:00:00Z';
const RESOURCE_METADATA = '/.well-known/oauth-protected-resource/api/v1/mcp';

describe('autorisation d’un assistant par le visiteur, sur PostgreSQL (#168)', () => {
  const clock = new FixedClock(START);
  let demo: DemoTestApp;
  let prisma: PrismaService;
  let app: NestExpressApplication;

  beforeAll(async () => {
    demo = await DemoTestApp.start(clock, { DEMO_MAX_PENDING_GENERATIONS: '100' });
    ({ app, prisma } = demo);
  }, 120_000);

  beforeEach(() => clock.set(START));

  afterAll(async () => {
    await demo?.stop();
  });

  function callMcp(tokens: Tokens): request.Test {
    return request(app.getHttpServer())
      .post('/api/v1/mcp')
      .set({
        accept: 'application/json, text/event-stream',
        authorization: `Bearer ${tokens.access_token}`,
        'mcp-protocol-version': '2025-11-25',
      })
      .send({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} });
  }

  it('Découverte : un 401 mène aux documents qui décrivent la connexion', async () => {
    const server = app.getHttpServer();

    const refused = await request(server).post('/api/v1/mcp').expect(401);
    expect(refused.headers['www-authenticate']).toBe(
      `Bearer resource_metadata="${ORIGIN}${RESOURCE_METADATA}", scope="demo:read demo:propose"`,
    );
    const resource = await request(server).get('/api/v1/mcp-resource-metadata').expect(200);
    expect(resource.body).toMatchObject({
      resource: MCP_URL,
      authorization_servers: [ISSUER],
      scopes_supported: ['demo:read', 'demo:propose'],
    });
    const metadata = await request(server)
      .get('/api/v1/oauth/.well-known/oauth-authorization-server')
      .expect(200);
    expect(metadata.body).toMatchObject({
      issuer: ISSUER,
      authorization_endpoint: `${ISSUER}/auth`,
      token_endpoint: `${ISSUER}/token`,
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
      client_id_metadata_document_supported: true,
      authorization_response_iss_parameter_supported: true,
    });
    expect(metadata.body).not.toHaveProperty('registration_endpoint');
  });

  it.each([
    ['Claude Code', CLAUDE_CODE, { returnHost: 'localhost', isLocalProgram: true }],
    ['Claude', HOSTED_CLAUDE, { returnHost: 'claude.ai', isLocalProgram: false }],
  ])('Autoriser %s : la page dit qui demande, puis l’accès lit cette démo', async (...example) => {
    const [name, application, destination] = example;
    const visitor = await demo.newVisitor();
    const client = new AssistantClient(app, application);

    const pending = await client.start();
    const described = (await client.describe(pending)).body as unknown;
    const decision = await client.decide(pending, 'approval', { demoCookie: visitor.cookie });
    const arrival = await client.returnTo(decision);
    const code = arrival.searchParams.get('code') ?? '';
    const tokens = (await client.exchangeCode(code, pending.codeVerifier).expect(200))
      .body as Tokens;

    expect(pending.page).toBe(`/autoriser/${pending.id}`);
    expect(assistantAuthorizationV1.parse(described)).toEqual({
      applicationName: name,
      ...destination,
      canPropose: true,
    });
    expect(arrival.origin + arrival.pathname).toBe(application.returnUrl);
    expect(arrival.searchParams.get('state')).toBe('etat-du-client');
    expect(arrival.searchParams.get('iss')).toBe(ISSUER);
    expect(tokens).toMatchObject({ token_type: 'Bearer', scope: 'demo:read demo:propose' });
    await callMcp(tokens).expect(200);
  });

  it('Demander la lecture seule : la page ne promet rien de plus, et l’accès non plus', async () => {
    const visitor = await demo.newVisitor();
    const client = new AssistantClient(app);

    const described = await client.describe(await client.start({ scope: 'demo:read' }));
    const tokens = await new AssistantClient(app).connect(visitor.cookie, { scope: 'demo:read' });

    expect(assistantAuthorizationV1.parse(described.body).canPropose).toBe(false);
    expect(tokens.scope).toBe('demo:read');
  });

  it('Refuser : le visiteur revient dans l’assistant, sans code ni accès', async () => {
    const visitor = await demo.newVisitor();
    const client = new AssistantClient(app);

    for (const demoCookie of [visitor.cookie, undefined]) {
      const pending = await client.start();
      const decision = await client.decide(pending, 'refusal', { demoCookie });
      const arrival = await client.returnTo(decision);

      expect(arrival.searchParams.get('error')).toBe('access_denied');
      expect(arrival.searchParams.has('code')).toBe(false);
    }
  });

  it('Aucune démo ouverte : la demande est décrite, mais ne peut pas être accordée', async () => {
    const client = new AssistantClient(app);
    const pending = await client.start();

    expect((await client.describe(pending)).status).toBe(200);
    expect((await client.decide(pending, 'approval')).status).toBe(401);

    const visitor = await demo.newVisitor();
    const decision = await client.decide(pending, 'approval', { demoCookie: visitor.cookie });
    expect(decision.status).toBe(200);
  });

  it('redemande l’accord à chaque connexion, même au même navigateur', async () => {
    const visitor = await demo.newVisitor();
    const client = new AssistantClient(app);
    await client.connect(visitor.cookie);

    const again = await client.start();

    expect(again.page).toBe(`/autoriser/${again.id}`);
  });

  it.each([
    ['application inconnue', { client_id: 'https://autre.test/client.json' }],
    ['adresse de retour inattendue', { redirect_uri: 'https://autre.test/callback' }],
    ['adresse de retour d’un autre chemin', { redirect_uri: 'http://localhost:51234/autre' }],
    ['application sans adresse de retour', { redirect_uri: '' }],
  ])('Application inconnue : %s est refusée, sans renvoi vers elle', async (_case, changes) => {
    const { page } = await new AssistantClient(app).start(changes);

    expect(page).toBe('/autoriser/refusee');
  });

  it('exige PKCE, et le renvoie à l’application comme une erreur', async () => {
    const client = new AssistantClient(app);

    const response = await client.openAuthorization('v'.repeat(43), {
      code_challenge: '',
      code_challenge_method: '',
    });

    expect(response.headers['location']).toContain('error=invalid_request');
  });

  it('Demande expirée ou ouverte ailleurs : rien n’est décrit ni accordé', async () => {
    const visitor = await demo.newVisitor();
    const client = new AssistantClient(app);
    const pending = await client.start();
    const otherBrowser = new AssistantClient(app);

    expect((await otherBrowser.describe(pending)).status).toBe(404);
    const stolen = await otherBrowser.decide(pending, 'approval', { demoCookie: visitor.cookie });
    expect(stolen.status).toBe(404);

    clock.advance({ minutes: 16 });
    expect((await client.describe(pending)).status).toBe(404);
    const late = await client.decide(pending, 'approval', { demoCookie: visitor.cookie });
    expect(late.status).toBe(404);
    const resumed = await client.browse(`/api/v1/oauth/auth/${pending.id}`);
    expect(resumed.headers['location']).toBe('/autoriser/expiree');
  });

  it('Une décision vient de la page de TRame, jamais d’un autre site', async () => {
    const visitor = await demo.newVisitor();
    const client = new AssistantClient(app);
    const pending = await client.start();
    const elsewhere = { demoCookie: visitor.cookie, origin: 'https://autre.test' };

    expect((await client.decide(pending, 'approval', elsewhere)).status).toBe(403);
    expect((await client.decide(pending, 'refusal', elsewhere)).status).toBe(403);
  });

  it('Un code ne sert qu’une fois, avec le secret de celui qui l’a demandé', async () => {
    const visitor = await demo.newVisitor();
    const client = new AssistantClient(app);
    const pending = await client.start();
    const decision = await client.decide(pending, 'approval', { demoCookie: visitor.cookie });
    const code = (await client.returnTo(decision)).searchParams.get('code') ?? '';

    await client.exchangeCode(code, 'x'.repeat(43)).expect(400);
    const tokens = (await client.exchangeCode(code, pending.codeVerifier).expect(200))
      .body as Tokens;
    const replayed = await client.exchangeCode(code, pending.codeVerifier).expect(400);

    expect(replayed.body).toMatchObject({ error: 'invalid_grant' });
    // Un code rejoué a peut-être été volé : l'accès qu'il a donné tombe aussi.
    await callMcp(tokens).expect(401);
  });

  it('Renouveler : le nouvel accès remplace l’ancien jeton de renouvellement', async () => {
    const visitor = await demo.newVisitor();
    const client = new AssistantClient(app);
    const first = await client.connect(visitor.cookie);

    const renewed = (await client.renew(first.refresh_token).expect(200)).body as Tokens;

    expect(renewed.refresh_token).not.toBe(first.refresh_token);
    await callMcp(renewed).expect(200);
    await client.renew(first.refresh_token).expect(400);
  });

  it('Démo terminée, puis reprise : accès mort à l’échéance, nouvelle démo sans l’ancienne', async () => {
    const ended = await demo.newVisitor();
    const client = new AssistantClient(app);
    const connected = await client.connect(ended.cookie);

    clock.set(Temporal.Instant.from(ended.session.expiresAt).subtract({ milliseconds: 1 }));
    const tokens = (await client.renew(connected.refresh_token).expect(200)).body as Tokens;
    await callMcp(tokens).expect(200);
    clock.set(ended.session.expiresAt);
    await callMcp(tokens).expect(401);
    const refused = await client.renew(tokens.refresh_token).expect(400);
    expect(refused.body).toMatchObject({ error: 'invalid_grant' });

    const next = await demo.newVisitor();
    await callMcp(await client.connect(next.cookie)).expect(200);
    await callMcp(tokens).expect(401);
  });

  it('N’enregistre aucun jeton en clair, et efface tout avec la démo', async () => {
    const visitor = await demo.newVisitor();
    const tokens = await new AssistantClient(app).connect(visitor.cookie);
    await new AssistantClient(app).start();

    const stored = JSON.stringify(await prisma.demoAssistantAuthorization.findMany());
    expect(stored).not.toContain(tokens.access_token);
    expect(stored).not.toContain(tokens.refresh_token);

    // Au-delà de toute démonstration ouverte par ce fichier.
    clock.advance({ hours: 50 });
    await app.get(PurgeDemos).execute();
    expect(await prisma.demoAssistantAuthorization.count()).toBe(0);
  });

  it('Révoquer depuis l’assistant : l’accès cesse aussitôt', async () => {
    const visitor = await demo.newVisitor();
    const client = new AssistantClient(app);
    const tokens = await client.connect(visitor.cookie);

    await request(app.getHttpServer())
      .post('/api/v1/oauth/token/revocation')
      .type('form')
      .send({ client_id: client.application.clientId, token: tokens.refresh_token })
      .expect(200);

    await callMcp(tokens).expect(401);
  });

  it('Panne pendant la demande : la page dit une panne, pas une application inconnue', async () => {
    const save = vi
      .spyOn(prisma.demoAssistantAuthorization, 'upsert')
      .mockRejectedValueOnce(new Error('base arrêtée'));

    const { page } = await new AssistantClient(app).start();

    expect(page).toBe('/autoriser/indisponible');
    save.mockRestore();
  });
});
