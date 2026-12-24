import { problemTypes } from '@trame/shared/contracts/problem-types';
import { DemoApi, DemoHttpError } from './demo-api';

const session = {
  siteId: '0190f0a0-0000-7000-8000-0000000000d1',
  weekStartsOn: '2026-12-28',
  expiresAt: '2026-12-25T10:00:00Z',
};

describe('DemoApi (US-021)', () => {
  it('entre avec le cookie du site et la clé de la tentative, sans jeton', async () => {
    const request = vi.fn<typeof fetch>(async () => Response.json(session));

    await expect(new DemoApi('/api/v1', request).enter('tentative-1')).resolves.toEqual(session);

    const [url, options] = request.mock.calls[0] ?? [];
    const headers = new Headers(options?.headers);
    expect(url).toBe('/api/v1/demo/session');
    expect(options).toMatchObject({ method: 'POST', credentials: 'same-origin' });
    expect(headers.get('idempotency-key')).toBe('tentative-1');
    expect(headers.has('authorization')).toBe(false);
  });

  it('distingue un navigateur sans démonstration d’une panne', async () => {
    const anonymous = new DemoApi('/api/v1', async () => new Response(null, { status: 401 }));
    const broken = new DemoApi('/api/v1', async () => new Response(null, { status: 502 }));

    await expect(anonymous.current()).resolves.toBeUndefined();
    await expect(broken.current()).rejects.toMatchObject({ status: 502 });
  });

  it('transmet le refus avec l’erreur', async () => {
    const api = new DemoApi('/api/v1', async () =>
      Response.json({ type: problemTypes.demoCapacityReached }, { status: 503 }),
    );

    const failure = await api.reset('retour-1').catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(DemoHttpError);
    expect(failure).toMatchObject({ status: 503, refusal: { kind: 'capacity' } });
  });
});
