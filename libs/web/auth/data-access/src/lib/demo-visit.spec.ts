import type { DemoSessionV1 } from '@trame/shared/contracts/demo';
import { DemoHttpError } from './demo-api';
import { type DemoGateway, DemoVisit } from './demo-visit';
import { WebSession, type IdentityDriver } from './session';

const FIRST: DemoSessionV1 = {
  siteId: '0190f0a0-0000-7000-8000-0000000000d1',
  weekStartsOn: '2026-12-28',
  expiresAt: '2026-12-25T10:00:00Z',
};
const RENEWED = { ...FIRST, siteId: '0190f0a0-0000-7000-8000-0000000000d2' };

function driver(isAuthenticated = false): IdentityDriver {
  return {
    initialize: async () => isAuthenticated,
    identity: () => ({ subject: 'kim', organizationId: 'org-A', roles: ['manager'] }),
    accessToken: async () => 'jeton',
    login: async () => undefined,
    reconnect: async () => undefined,
    logout: async () => undefined,
    onExpired: () => undefined,
  };
}

describe('DemoVisit (US-021)', () => {
  let web: WebSession;
  let api: { [Method in keyof DemoGateway]: ReturnType<typeof vi.fn<DemoGateway[Method]>> };
  let visit: DemoVisit;

  beforeEach(async () => {
    let count = 0;
    web = new WebSession(driver());
    await web.initialize();
    api = {
      current: vi.fn(async () => undefined),
      enter: vi.fn(async () => FIRST),
      reset: vi.fn(async () => RENEWED),
    };
    visit = new DemoVisit(api, web, () => `cle-${(count += 1)}`, true);
  });

  it('entre sans compte : le visiteur est identifié et ses requêtes partent sans jeton', async () => {
    await expect(visit.enter()).resolves.toEqual(FIRST);

    expect(visit.session()).toEqual(FIRST);
    expect(web.status()).toBe('authenticated');
    expect(web.identity()?.roles).toEqual(['demo-visitor']);
    await expect(web.token()).resolves.toBeUndefined();
  });

  it('retrouve la démonstration du navigateur au rechargement', async () => {
    api.current.mockResolvedValue(FIRST);

    await visit.restore();

    expect(visit.session()).toEqual(FIRST);
    expect(api.enter).not.toHaveBeenCalled();
  });

  it('laisse la place au compte connecté, et ne demande rien quand la démo est fermée', async () => {
    const account = new WebSession(driver(true));
    await account.initialize();
    await new DemoVisit(api, account, () => 'cle', true).restore();
    await new DemoVisit(api, web, () => 'cle', false).restore();

    expect(api.current).not.toHaveBeenCalled();
    expect(account.identity()?.roles).toEqual(['manager']);
  });

  it('garde la clé d’une entrée dont la réponse est perdue, puis en change après un 409', async () => {
    api.enter.mockRejectedValueOnce(new TypeError('réseau'));
    api.enter.mockRejectedValueOnce(new DemoHttpError(409));

    await visit.enter();
    expect(visit.failure()).toEqual({ kind: 'unavailable' });
    await visit.enter();
    await visit.enter();

    expect(api.enter.mock.calls).toEqual([['cle-1'], ['cle-1'], ['cle-2']]);
    expect(visit.failure()).toBeUndefined();
  });

  it('n’envoie qu’une entrée pour un double clic', async () => {
    await Promise.all([visit.enter(), visit.enter()]);

    expect(api.enter).toHaveBeenCalledOnce();
  });

  it('reconnaît la limite d’entrées par adresse, posée avant l’API', async () => {
    api.enter.mockRejectedValue(new DemoHttpError(429));

    await expect(visit.enter()).resolves.toBeUndefined();

    expect(visit.failure()).toEqual({ kind: 'too-many-entries' });
    expect(web.status()).toBe('anonymous');
  });

  it('revient au scénario initial : nouvel entrepôt, même visiteur', async () => {
    await visit.enter();

    await expect(visit.reset()).resolves.toEqual(RENEWED);

    expect(visit.session()).toEqual(RENEWED);
    expect(web.identity()?.organizationId).toBe(RENEWED.siteId);
  });

  it('garde le scénario actuel quand le retour échoue, et réessaie avec la même clé', async () => {
    await visit.enter();
    api.reset.mockRejectedValueOnce(new DemoHttpError(500));

    await expect(visit.reset()).resolves.toBeUndefined();

    expect(visit.session()).toEqual(FIRST);
    expect(visit.failure()).toEqual({ kind: 'unavailable' });
    await visit.reset();
    expect(api.reset.mock.calls).toEqual([['cle-2'], ['cle-2']]);
  });

  it.each([401, 404])('annonce la fin quand le retour répond %i', async (status) => {
    await visit.enter();
    api.reset.mockRejectedValue(new DemoHttpError(status));

    await visit.reset();

    expect(visit.hasEnded()).toBe(true);
    expect(web.identity()).toBeUndefined();
  });

  it('annonce la fin quand une requête du planning est refusée, puis permet une nouvelle entrée', async () => {
    await visit.enter();
    web.expire();
    expect(visit.hasEnded()).toBe(true);

    await visit.enter();

    expect(visit.hasEnded()).toBe(false);
    expect(api.enter.mock.calls).toEqual([['cle-1'], ['cle-2']]);
  });
});
