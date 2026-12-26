import type { Actor } from '@trame/platform/auth';
import type { Request } from 'express';
import { demoRequestAuthorizer } from './demo-access-policy';

const ORIGIN = 'https://demo.test';
const visitor: Actor = {
  userId: 'v-1',
  organizationId: 'org-v',
  roles: ['manager', 'demo-visitor'],
};
const assistant: Actor = { userId: 'v-1', organizationId: 'org-v', roles: ['demo-assistant'] };
const manager: Actor = { userId: 'u-1', organizationId: 'org-a', roles: ['manager'] };

function requestTo(method: string, path: string, origin?: string): Request {
  const headers = origin === undefined ? {} : { origin };
  return { method, baseUrl: '', route: { path }, headers } as unknown as Request;
}

describe('droits d’un visiteur de la démonstration', () => {
  const authorize = demoRequestAuthorizer(ORIGIN);

  it('ouvre la lecture du planning, sans exiger d’origine', () => {
    expect(authorize(visitor, requestTo('GET', '/api/v1/schedule-generations'))).toBe(true);
  });

  it.each([
    ['POST', '/api/v1/sites'],
    ['POST', '/api/v1/skills'],
    ['DELETE', '/api/v1/skills/:skillId'],
    ['POST', '/api/v1/diagnostics'],
    ['GET', '/api/v1/route-ajoutee-plus-tard'],
  ])('refuse %s %s, absente de la liste', (method, path) => {
    expect(authorize(visitor, requestTo(method, path, ORIGIN))).toBe(false);
  });

  it.each([undefined, 'null', 'https://autre.test', 'https://demo.test.autre.test'])(
    'refuse une écriture dont l’origine est %s',
    (origin) => {
      expect(authorize(visitor, requestTo('PUT', '/api/v1/coverage-needs', origin))).toBe(false);
    },
  );

  it('accepte une écriture du scénario depuis le site', () => {
    expect(authorize(visitor, requestTo('PUT', '/api/v1/coverage-needs', ORIGIN))).toBe(true);
  });

  it.each(['adjustment-checks', 'draft/adjustments', 'draft/undo', 'draft/redo', 'draft/abandon'])(
    'ouvre l’ajustement à la main, depuis le site seulement : %s (US-070, US-073)',
    (action) => {
      const route = `/api/v1/schedule-generations/:generationId/${action}`;

      expect(authorize(visitor, requestTo('POST', route, ORIGIN))).toBe(true);
      expect(authorize(visitor, requestTo('POST', route))).toBe(false);
    },
  );

  it.each(['apply', 'dismiss'])(
    'laisse le visiteur, et lui seul, décider d’une proposition : %s (#168)',
    (decision) => {
      const route = `/api/v1/adjustment-proposals/:proposalId/${decision}`;

      expect(authorize(visitor, requestTo('POST', route, ORIGIN))).toBe(true);
      expect(authorize(visitor, requestTo('POST', route))).toBe(false);
      expect(authorize(assistant, requestTo('POST', route, ORIGIN))).toBe(false);
    },
  );

  it.each([
    ['POST', '/api/v1/mcp', undefined, true],
    ['POST', '/api/v1/mcp', ORIGIN, true],
    ['POST', '/api/v1/mcp', 'https://autre.test', false],
    ['POST', '/api/v1/mcp', 'null', false],
    ['GET', '/api/v1/sites', undefined, false],
    ['POST', '/api/v1/assistant-authorizations/:authorizationId/approval', ORIGIN, false],
  ])('assistant : %s %s, origine %s, ouvert : %s', (method, path, origin, isOpen) => {
    expect(authorize(assistant, requestTo(method, path, origin))).toBe(isOpen);
  });

  it('ferme le serveur MCP au visiteur lui-même', () => {
    expect(authorize(visitor, requestTo('POST', '/api/v1/mcp', ORIGIN))).toBe(false);
  });

  it('ne change rien pour un compte : ses rôles seuls décident', () => {
    expect(authorize(manager, requestTo('POST', '/api/v1/sites'))).toBe(true);
  });
});
