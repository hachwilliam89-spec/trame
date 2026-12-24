import { problemTypes } from '@trame/shared/contracts/problem-types';
import { readDemoRefusal } from './demo-refusal';

function refused(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/problem+json', ...headers },
  });
}

describe('refus de la démonstration (US-021)', () => {
  it('donne l’instant où réessayer, à partir de l’heure du serveur', async () => {
    const response = refused(
      429,
      { type: problemTypes.demoQuotaExceeded },
      { date: 'Thu, 24 Dec 2026 12:00:00 GMT', 'retry-after': '720' },
    );

    await expect(readDemoRefusal(response)).resolves.toEqual({
      kind: 'quota',
      retryAfterSeconds: 720,
      retryAt: '2026-12-24T12:12:00.000Z',
    });
  });

  it.each([
    [429, problemTypes.demoGenerationInProgress, 'in-progress'],
    [503, problemTypes.demoCapacityReached, 'capacity'],
  ])('reconnaît le refus %i %s', async (status, type, kind) => {
    await expect(readDemoRefusal(refused(status, { type }))).resolves.toEqual({
      kind,
      retryAfterSeconds: undefined,
      retryAt: undefined,
    });
  });

  it('ne prend pas une panne ou la limite de Traefik pour un quota', async () => {
    const proxyLimit = new Response('Too Many Requests', { status: 429 });

    await expect(readDemoRefusal(proxyLimit)).resolves.toBeUndefined();
    await expect(readDemoRefusal(refused(503, { type: 'about:blank' }))).resolves.toBeUndefined();
    await expect(readDemoRefusal(refused(500, {}))).resolves.toBeUndefined();
  });
});
