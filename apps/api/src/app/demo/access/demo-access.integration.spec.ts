import type { NestExpressApplication } from '@nestjs/platform-express';
import type { PrismaService } from '@trame/api/database';
import { FixedClock } from '@trame/platform/clock';
import type { DemoSessionV1 } from '@trame/shared/contracts';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import {
  cookieOf,
  DEMO_ENTRY as ENTRY,
  DEMO_TEST_ORIGIN as ORIGIN,
  DemoTestApp,
  type Visitor,
} from '../../../testing/demo-app';
import { DEMO_ROUTES, MCP_PATH } from './demo-access-policy';

const START = '2026-12-24T10:00:00Z';

describe('accès visiteur à la démonstration, sur PostgreSQL (US-021)', () => {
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

  const enter = (key?: string, headers?: Record<string, string>) => demo.enter(key, headers);
  const newVisitor = (): Promise<Visitor> => demo.newVisitor();
  const read = (path: string, cookie: string) => demo.read(path, cookie);

  it('Entrée sans inscription : entrepôt, planning demandé et cookie protégé', async () => {
    const response = await enter().expect(200);
    const session = response.body as DemoSessionV1;

    const setCookie = String(response.headers['set-cookie']);
    expect(setCookie).toMatch(/^__Host-trame-demo=[A-Za-z0-9_-]{43};/);
    expect(setCookie).toContain('Max-Age=86400;');
    expect(setCookie).toContain('Path=/;');
    expect(setCookie).toMatch(/HttpOnly; Secure; SameSite=Strict$/);
    expect(setCookie).not.toMatch(/Domain/i);
    expect(session).toMatchObject({
      weekStartsOn: '2026-12-28',
      expiresAt: '2026-12-25T10:00:00Z',
    });
    const generations = await read(
      `/schedule-generations?siteId=${session.siteId}&weekStartsOn=${session.weekStartsOn}`,
      cookieOf(response),
    );
    expect(generations.status).toBe(200);
    expect(JSON.stringify(generations.body)).toContain('"QUEUED"');
  });

  it('ne garde que l’empreinte du jeton et de la clé d’entrée', async () => {
    const key = randomUUID();
    const token = cookieOf(await enter(key).expect(200)).split('=')[1] ?? '';

    const stored = JSON.stringify(await prisma.demoSession.findMany({ include: { tokens: true } }));

    expect(token).toHaveLength(43);
    expect(stored).not.toContain(token);
    expect(stored).not.toContain(key);
  });

  it('Retour dans le même navigateur : même entrepôt, sans prolongation', async () => {
    const visitor = await newVisitor();
    clock.advance({ hours: 2 });

    const reloaded = await read('/demo/session', visitor.cookie).expect(200);
    const again = await enter(randomUUID(), { cookie: visitor.cookie }).expect(200);

    expect(reloaded.body).toEqual(visitor.session);
    expect(again.body).toEqual(visitor.session);
    expect(again.headers['set-cookie']).toBeUndefined();
  });

  it('Création répétée : deux envois simultanés rendent la même démonstration', async () => {
    const before = await prisma.demoSession.count();
    const key = randomUUID();

    const [first, second] = await Promise.all([enter(key), enter(key)]);

    expect([first.status, second.status]).toEqual([200, 200]);
    expect(second.body).toEqual(first.body);
    // Le navigateur garde l'un ou l'autre cookie : les deux ouvrent la même session.
    await read('/demo/session', cookieOf(first)).expect(200);
    await read('/demo/session', cookieOf(second)).expect(200);
    expect(await prisma.demoSession.count()).toBe(before + 1);
    const siteCount = await prisma.site.count();
    expect(siteCount).toBe(before + 1);
  });

  it('ouvre au visiteur tout ce que l’écran du planning lit pour s’afficher', async () => {
    const { cookie, session } = await newVisitor();
    const { siteId, weekStartsOn } = session;

    for (const path of [
      `/sites/${siteId}`,
      '/skills?limit=100',
      `/sites/${siteId}/positions?limit=100`,
      `/sites/${siteId}/shift-templates?limit=100`,
      `/sites/${siteId}/rule-parameters`,
      `/coverage-needs?siteId=${siteId}&weekStartsOn=${weekStartsOn}`,
      `/absences?siteId=${siteId}&weekStartsOn=${weekStartsOn}`,
      `/absence-valuations?siteId=${siteId}&weekStartsOn=${weekStartsOn}`,
      `/employees?siteId=${siteId}&limit=100`,
      `/schedule-generations?siteId=${siteId}&weekStartsOn=${weekStartsOn}`,
    ]) {
      const response = await read(path, cookie);
      expect([path, response.status]).toEqual([path, 200]);
    }
  });

  it('Isolation : un visiteur ne lit ni ne modifie l’entrepôt d’un autre', async () => {
    const first = await newVisitor();
    const second = await newVisitor();
    const { siteId, weekStartsOn } = first.session;
    const generationOfFirst = await prisma.scheduleGeneration.findFirstOrThrow({
      where: { siteId },
    });

    const sites = await read('/sites', second.cookie).expect(200);
    expect((sites.body as { items: { id: string }[] }).items.map(({ id }) => id)).toEqual([
      second.session.siteId,
    ]);
    await read(`/sites/${siteId}`, second.cookie).expect(404);
    await read(`/schedule-generations/${generationOfFirst.id}`, second.cookie).expect(404);
    // Ses propres calculs terminés, le second visiteur n'est arrêté que par l'isolation.
    await prisma.scheduleGeneration.updateMany({
      where: { siteId: second.session.siteId },
      data: { status: 'FAILED', failure: 'PROCESSING_FAILED', finishedAt: new Date(START) },
    });
    await request(app.getHttpServer())
      .post('/api/v1/schedule-generations')
      .set({ cookie: second.cookie, origin: ORIGIN, 'idempotency-key': randomUUID() })
      .send({ siteId, weekStartsOn })
      .expect(404);
    expect(await prisma.scheduleGeneration.count({ where: { siteId } })).toBe(1);
  });

  it('Organisation imposée par le serveur : un identifiant fourni est sans effet', async () => {
    const first = await newVisitor();
    const second = await newVisitor();
    const { organizationId } = await prisma.site.findFirstOrThrow({
      where: { id: first.session.siteId },
    });

    const sites = await read(`/sites?organizationId=${organizationId}`, second.cookie).set(
      'x-organization-id',
      organizationId,
    );

    expect(JSON.stringify(sites.body)).not.toContain(first.session.siteId);
  });

  it('Droits bornés : chaque route de l’API est fermée au visiteur, sauf la liste', async () => {
    const visitor = await newVisitor();
    // Le serveur MCP ne reconnaît que le jeton d'un assistant : `assistant.integration.spec.ts`.
    const routes = protectedRoutesOf(app).filter((route) => !route.endsWith(` ${MCP_PATH}`));
    // Des identifiants mal formés : une route ouverte répond 400 ou 200, et ne modifie rien.
    const statuses = new Map<string, number>();
    for (const route of routes) {
      const [method = '', path = ''] = route.split(' ');
      const url = path.replace(/:\w+/g, 'inconnu');
      const response = await request(app.getHttpServer())
        [method.toLowerCase() as 'get'](url)
        .set({ cookie: visitor.cookie, origin: ORIGIN });
      statuses.set(route, response.status);
    }

    const open = routes.filter((route) => statuses.get(route) !== 403);
    expect(new Set(open)).toEqual(DEMO_ROUTES);
    expect(routes.length).toBeGreaterThan(DEMO_ROUTES.size);
    expect([...statuses.values()].filter((status) => status >= 500 || status === 401)).toEqual([]);
  });

  it.each([undefined, 'https://autre.test'])(
    'Écriture sans origine autorisée (%s) : ni session, ni modification',
    async (origin) => {
      const visitor = await newVisitor();
      const sessions = await prisma.demoSession.count();
      const headers: Record<string, string> = { 'idempotency-key': randomUUID() };
      if (origin !== undefined) {
        headers['origin'] = origin;
      }

      await request(app.getHttpServer()).post(ENTRY).set(headers).expect(403);
      await request(app.getHttpServer())
        .post('/api/v1/schedule-generations')
        .set({ ...headers, cookie: visitor.cookie })
        .send({ siteId: visitor.session.siteId, weekStartsOn: visitor.session.weekStartsOn })
        .expect(403);

      expect(await prisma.demoSession.count()).toBe(sessions);
      const { siteId } = visitor.session;
      expect(await prisma.scheduleGeneration.count({ where: { siteId } })).toBe(1);
    },
  );

  it('Compte réel : un jeton refusé ne se rabat pas sur la session de démonstration', async () => {
    const { cookie } = await newVisitor();

    await read('/sites', cookie).set('authorization', 'Bearer refuse').expect(401);
    await read('/sites', cookie).expect(200);
  });

  it('Expiration : plus aucun accès à 24 heures, puis une nouvelle démonstration', async () => {
    const visitor = await newVisitor();
    clock.advance({ hours: 24 });

    await read('/sites', visitor.cookie).expect(401);
    const next = await enter(randomUUID(), { cookie: visitor.cookie }).expect(200);

    expect((next.body as DemoSessionV1).siteId).not.toBe(visitor.session.siteId);
  });

  it('refuse une clé d’entrée devinable et une tentative trop ancienne', async () => {
    const key = randomUUID();
    await enter(key).expect(200);
    clock.advance({ minutes: 10 });

    await enter('1').expect(400);
    await enter(key).expect(409);
  });

  it('Service indisponible : un échec en fin d’entrée ne laisse rien, et se réessaie', async () => {
    const key = randomUUID();
    const sessions = await prisma.demoSession.count();
    const sites = await prisma.site.count();
    await prisma.$executeRaw`ALTER TABLE demo.session_tokens RENAME TO session_tokens_absente`;

    const failed = await enter(key);
    await prisma.$executeRaw`ALTER TABLE demo.session_tokens_absente RENAME TO session_tokens`;

    expect(failed.status).toBe(500);
    expect(failed.headers['content-type']).toMatch(/^application\/problem\+json/);
    expect(await prisma.demoSession.count()).toBe(sessions);
    expect(await prisma.site.count()).toBe(sites);
    await enter(key).expect(200);
  });
});

/** Toutes les routes déclarées dans Express, sauf celles qui sont publiques. */
function protectedRoutesOf(app: NestExpressApplication): string[] {
  const { router } = app.getHttpAdapter().getInstance() as unknown as {
    router: { stack: { route?: { path: string; methods: Record<string, boolean> } }[] };
  };
  const publicRoutes = new Set([
    `POST ${ENTRY}`,
    'GET /api/v1/health/live',
    'GET /api/v1/health/ready',
    // Demande d'un assistant (#168) : on la lit et on la refuse sans démonstration. L'accord, lui,
    // exige le visiteur. `assistant-authorization.integration.spec.ts` couvre ces routes.
    'GET /api/v1/mcp-resource-metadata',
    'GET /api/v1/assistant-authorizations/:authorizationId',
    'GET /api/v1/assistant-authorizations/:authorizationId/request',
    'POST /api/v1/assistant-authorizations/:authorizationId/refusal',
  ]);
  return router.stack
    .flatMap(({ route }) => (route === undefined || isMiddleware(route.path) ? [] : [route]))
    .flatMap(({ path, methods }) =>
      Object.keys(methods).map((method) => `${method.toUpperCase()} ${path}`),
    )
    .filter((route) => !publicRoutes.has(route));
}

/** Nest déclare ses middlewares, comme les logs, sur un chemin générique et toutes les méthodes. */
function isMiddleware(path: string): boolean {
  return path.includes('*');
}
