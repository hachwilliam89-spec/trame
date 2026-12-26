import type { DemoSessionV1 } from '@trame/shared/contracts/demo';
import { type DemoGateway, DemoVisit } from './demo-visit';
import { LastSpace, type Space } from './last-space';
import { type IdentityDriver, WebSession } from './session';
import { openLastSpace } from './space-opening';

const DEMO: DemoSessionV1 = {
  siteId: '0190f0a0-0000-7000-8000-0000000000d1',
  weekStartsOn: '2026-12-28',
  expiresAt: '2026-12-27T13:20:00Z',
};

describe('Ouverture du dernier espace (US-021)', () => {
  let driver: { [Method in keyof IdentityDriver]: IdentityDriver[Method] };
  let api: { [Method in keyof DemoGateway]: ReturnType<typeof vi.fn<DemoGateway[Method]>> };
  let session: WebSession;
  let demo: DemoVisit;
  let lastSpace: LastSpace;
  const reconnect = vi.fn<IdentityDriver['reconnect']>();
  const beforeLeaving = vi.fn();

  beforeEach(() => {
    const values = new Map<string, string>();
    reconnect.mockReset().mockResolvedValue(undefined);
    beforeLeaving.mockReset();
    driver = {
      initialize: async () => false,
      identity: () => ({ subject: 'kim', organizationId: 'org-A', roles: ['manager'] }),
      accessToken: async () => 'jeton',
      login: async () => undefined,
      reconnect,
      logout: async () => undefined,
      onExpired: () => undefined,
    };
    api = {
      current: vi.fn(async () => DEMO),
      enter: vi.fn(async () => DEMO),
      reset: vi.fn(async () => DEMO),
    };
    session = new WebSession(driver);
    demo = new DemoVisit(api, session, () => 'cle', true);
    lastSpace = new LastSpace(() => ({
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => void values.set(key, value),
    }));
  });

  function open(space: Space | undefined, isSignInReturn = false) {
    if (space !== undefined) lastSpace.remember(space);
    return openLastSpace({
      session,
      demo,
      lastSpace,
      isSignInReturn,
      asksVisitor: false,
      beforeLeaving,
    });
  }

  it('retient le compte qui vient de se connecter, sans regarder la démonstration', async () => {
    driver.initialize = async () => true;

    await expect(open('demo', true)).resolves.toBe('opened');

    expect(lastSpace.read()).toBe('compte');
    expect(session.identity()?.subject).toBe('kim');
    expect(api.current).not.toHaveBeenCalled();
  });

  it.each(['compte', 'sortie', 'demo', undefined] as const)(
    'demande d’un assistant, dernier espace « %s » : la page reste, sans rien ouvrir',
    async (space) => {
      if (space !== undefined) lastSpace.remember(space);
      const opening = { session, demo, lastSpace, isSignInReturn: false, beforeLeaving };

      await expect(openLastSpace({ ...opening, asksVisitor: true })).resolves.toBe('opened');

      expect(reconnect).not.toHaveBeenCalled();
      expect(demo.waiting()).toEqual(DEMO);
      expect(session.status()).toBe('anonymous');
      expect(lastSpace.read()).toBe(space);
    },
  );

  it('page rechargée avec un compte : demande la session à Keycloak, sans ouvrir la démo', async () => {
    await expect(open('compte')).resolves.toBe('leaving');

    expect(beforeLeaving).toHaveBeenCalledOnce();
    expect(reconnect).toHaveBeenCalledOnce();
    expect(api.current).not.toHaveBeenCalled();
  });

  it('session finie : le dit, ne redemande rien et propose la démo sans l’ouvrir', async () => {
    await expect(open('compte', true)).resolves.toBe('opened');

    expect(reconnect).not.toHaveBeenCalled();
    expect(session.status()).toBe('expired');
    expect(demo.session()).toBeUndefined();
    expect(demo.hasEnded()).toBe(false);
    expect(demo.waiting()).toEqual(DEMO);
  });

  it('service d’identification arrêté : le dit et propose la démo', async () => {
    reconnect.mockRejectedValue(new TypeError('réseau'));

    await expect(open('compte')).resolves.toBe('opened');

    expect(session.status()).toBe('unavailable');
    expect(demo.session()).toBeUndefined();
    expect(demo.waiting()).toEqual(DEMO);
  });

  it('après une déconnexion : ni compte ni démo ne s’ouvrent seuls', async () => {
    await expect(open('accueil', true)).resolves.toBe('opened');

    expect(reconnect).not.toHaveBeenCalled();
    expect(session.status()).toBe('anonymous');
    expect(demo.waiting()).toEqual(DEMO);
  });

  it('personne passée dans la démo depuis son compte : elle y reste (issue 179)', async () => {
    await expect(open('demo-compte')).resolves.toBe('opened');

    expect(reconnect).not.toHaveBeenCalled();
    expect(demo.session()).toEqual(DEMO);
    expect(lastSpace.read()).toBe('demo-compte');
  });

  it('déconnexion depuis la démo : retrouve la session du compte, puis la ferme', async () => {
    const logout = vi.spyOn(driver, 'logout');

    await expect(open('sortie')).resolves.toBe('leaving');
    expect(reconnect).toHaveBeenCalledOnce();
    expect(logout).not.toHaveBeenCalled();

    driver.initialize = async () => true;
    await expect(open(undefined, true)).resolves.toBe('leaving');
    expect(logout).toHaveBeenCalledOnce();
    expect(lastSpace.read()).toBe('accueil');
  });

  it('déconnexion depuis la démo, session déjà finie : arrive sur l’accueil', async () => {
    await expect(open('sortie', true)).resolves.toBe('opened');

    expect(session.status()).toBe('anonymous');
    expect(lastSpace.read()).toBe('accueil');
    expect(demo.waiting()).toEqual(DEMO);
  });

  it('entrée préparée depuis un compte : l’espace du compte reste ouvert', async () => {
    driver.initialize = async () => true;
    await open('compte', true);

    await expect(demo.prepare()).resolves.toEqual(DEMO);

    expect(session.identity()?.subject).toBe('kim');
    expect(demo.session()).toBeUndefined();
  });

  it('service arrêté pendant la démo : le visiteur la garde', async () => {
    reconnect.mockRejectedValue(new TypeError('réseau'));
    await open('demo-compte');

    await expect(session.reconnect()).resolves.toBe(false);

    expect(demo.session()).toEqual(DEMO);
  });

  it.each([undefined, 'demo'] as const)(
    'visiteur (%s) : sa démonstration s’ouvre comme avant',
    async (space) => {
      await expect(open(space)).resolves.toBe('opened');

      expect(reconnect).not.toHaveBeenCalled();
      expect(demo.session()).toEqual(DEMO);
      expect(demo.waiting()).toBeUndefined();
    },
  );

  it('reprendre la démo proposée l’ouvre pour de bon', async () => {
    await open('accueil');

    await demo.enter();

    expect(demo.session()).toEqual(DEMO);
    expect(demo.waiting()).toBeUndefined();
  });
});
