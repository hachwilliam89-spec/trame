import type { NestExpressApplication } from '@nestjs/platform-express';
import { createHash, randomBytes } from 'node:crypto';
import request from 'supertest';
import { DEMO_TEST_ORIGIN } from './demo-app';

export const CLAUDE_CODE = {
  clientId: 'https://claude.ai/oauth/claude-code-client-metadata',
  returnUrl: 'http://localhost:51234/callback',
};
export const HOSTED_CLAUDE = {
  clientId: 'https://claude.ai/oauth/mcp-oauth-client-metadata',
  returnUrl: 'https://claude.ai/api/mcp/auth_callback',
};

export const MCP_URL = `${DEMO_TEST_ORIGIN}/api/v1/mcp`;
export const ISSUER = `${DEMO_TEST_ORIGIN}/api/v1/oauth`;
const AUTHORIZATIONS = '/api/v1/assistant-authorizations';

type Application = typeof CLAUDE_CODE;

export interface Tokens {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  scope: string;
  token_type: string;
}

export interface PendingAuthorization {
  id: string;
  /** Page où le navigateur est arrivé. */
  page: string;
  codeVerifier: string;
}

/** Joue le navigateur du visiteur et son assistant, avec les vraies adresses d'OAuth. */
export class AssistantClient {
  private readonly browserCookies = new Map<string, string>();

  constructor(
    private readonly app: NestExpressApplication,
    readonly application: Application = CLAUDE_CODE,
  ) {}

  /** Ouvre l'adresse d'autorisation, comme le fait l'assistant, et suit la première redirection. */
  async start(changes: Record<string, string> = {}): Promise<PendingAuthorization> {
    const codeVerifier = randomBytes(32).toString('base64url');
    const response = await this.openAuthorization(codeVerifier, changes);
    const firstStop = response.headers['location'] ?? '';
    const landing = firstStop.startsWith(AUTHORIZATIONS) ? await this.browse(firstStop) : response;
    return {
      id: firstStop.split('/').at(-1) ?? '',
      page: landing.headers['location'] ?? '',
      codeVerifier,
    };
  }

  openAuthorization(
    codeVerifier: string,
    changes: Record<string, string> = {},
  ): Promise<request.Response> {
    const query = new URLSearchParams({
      client_id: this.application.clientId,
      redirect_uri: this.application.returnUrl,
      response_type: 'code',
      scope: 'demo:read demo:propose',
      state: 'etat-du-client',
      resource: MCP_URL,
      code_challenge: createHash('sha256').update(codeVerifier).digest('base64url'),
      code_challenge_method: 'S256',
      ...changes,
    });
    return this.browse(`/api/v1/oauth/auth?${query.toString()}`);
  }

  /** Une lecture de la page elle-même, avec les cookies du navigateur. */
  async browse(url: string, demoCookie?: string): Promise<request.Response> {
    const response = await request(this.app.getHttpServer())
      .get(url.replace(DEMO_TEST_ORIGIN, ''))
      .set({ cookie: this.cookies(demoCookie) });
    this.remember(response);
    return response;
  }

  async decide(
    pending: PendingAuthorization,
    decision: 'approval' | 'refusal',
    { demoCookie, origin = DEMO_TEST_ORIGIN }: { demoCookie?: string; origin?: string } = {},
  ): Promise<request.Response> {
    return request(this.app.getHttpServer())
      .post(`${AUTHORIZATIONS}/${pending.id}/${decision}`)
      .set({ cookie: this.cookies(demoCookie), origin });
  }

  describe(pending: PendingAuthorization): Promise<request.Response> {
    return this.browse(`${AUTHORIZATIONS}/${pending.id}/request`);
  }

  /** Suit l'adresse rendue par la décision : le navigateur arrive chez l'assistant. */
  async returnTo(decision: request.Response): Promise<URL> {
    const { returnUrl } = decision.body as { returnUrl: string };
    const response = await this.browse(returnUrl);
    return new URL(response.headers['location'] ?? '');
  }

  exchangeCode(code: string, codeVerifier: string): request.Test {
    return this.token({
      grant_type: 'authorization_code',
      code,
      redirect_uri: this.application.returnUrl,
      code_verifier: codeVerifier,
    });
  }

  renew(refreshToken: string): request.Test {
    return this.token({ grant_type: 'refresh_token', refresh_token: refreshToken });
  }

  /** Le parcours complet : demande, accord du visiteur, retour, puis échange du code. */
  async connect(demoCookie: string, changes: Record<string, string> = {}): Promise<Tokens> {
    const pending = await this.start(changes);
    const decision = await this.decide(pending, 'approval', { demoCookie });
    const arrival = await this.returnTo(decision);
    const code = arrival.searchParams.get('code') ?? '';
    const response = await this.exchangeCode(code, pending.codeVerifier);
    if (response.status !== 200) {
      throw new Error(`Échange refusé : ${response.text}`);
    }
    return response.body as Tokens;
  }

  private token(body: Record<string, string>): request.Test {
    return request(this.app.getHttpServer())
      .post('/api/v1/oauth/token')
      .type('form')
      .send({ client_id: this.application.clientId, resource: MCP_URL, ...body });
  }

  private cookies(demoCookie?: string): string {
    const own = Array.from(this.browserCookies, ([name, value]) => `${name}=${value}`);
    return [...own, ...(demoCookie === undefined ? [] : [demoCookie])].join('; ');
  }

  private remember(response: request.Response): void {
    const received = response.headers['set-cookie'] as unknown as string[] | undefined;
    for (const cookie of received ?? []) {
      const [pair = ''] = cookie.split(';');
      const separator = pair.indexOf('=');
      this.browserCookies.set(pair.slice(0, separator), pair.slice(separator + 1));
    }
  }
}
