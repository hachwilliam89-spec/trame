import { AuthenticationRequired } from '@trame/web/auth/data-access';
import { PlanningHttpError } from './planning-api';
import { SavedList, type ListStore } from './saved-list';

/** Liste distante simulée : un changement y ajoute un nom. */
function fakeStore() {
  let remote = ['Camille'];
  return {
    addRemotely: (name: string) => {
      remote = [...remote, name];
    },
    read: vi.fn(async (_signal: AbortSignal) => remote),
    apply: vi.fn(async (_items: string[], name: string, _signal: AbortSignal) => {
      remote = [...remote, name];
      return remote;
    }),
    isApplied: (items: string[], name: string) => items.includes(name),
  } satisfies ListStore<string[], string> & { addRemotely(name: string): void };
}

describe('Changements enregistrés par un bouton (US-094)', () => {
  let store: ReturnType<typeof fakeStore>;
  let abort: AbortController;
  let expire: ReturnType<typeof vi.fn<() => void>>;
  let list: SavedList<string[], string>;

  beforeEach(() => {
    store = fakeStore();
    abort = new AbortController();
    expire = vi.fn<() => void>();
    list = new SavedList(['Camille'], store, abort.signal, expire);
  });

  it('montre le changement une fois confirmé', async () => {
    expect(await list.submit('Yanis')).toBe(true);

    expect(list.items()).toEqual(['Camille', 'Yanis']);
    expect(list.saving()).toBe(false);
  });

  it('un second clic pendant l’enregistrement ne crée pas de doublon', async () => {
    const first = list.submit('Yanis');
    expect(await list.submit('Yanis')).toBe(false);
    await first;

    expect(store.apply).toHaveBeenCalledOnce();
  });

  it('une réponse perdue après un enregistrement réussi n’est ni refusée ni renvoyée', async () => {
    store.apply.mockImplementationOnce(async (_items, name) => {
      store.addRemotely(name);
      throw new TypeError('Failed to fetch');
    });

    expect(await list.submit('Yanis')).toBe(true);
    expect(list.items()).toEqual(['Camille', 'Yanis']);
    expect(list.refusal()).toBeUndefined();
  });

  it('BDD : une panne garde le changement à réessayer, sans le compter', async () => {
    store.apply.mockRejectedValueOnce(new TypeError('Failed to fetch'));

    expect(await list.submit('Yanis')).toBe(false);
    expect(list.items()).toEqual(['Camille']);
    expect(list.refusal()).toEqual({ reason: 'failed', change: 'Yanis' });

    expect(await list.retry()).toBe(true);
    expect(list.items()).toEqual(['Camille', 'Yanis']);
    expect(list.refusal()).toBeUndefined();
  });

  it('garde l’heure où réessayer quand le quota de modifications est atteint (US-021)', async () => {
    const retryAt = '2026-12-24T12:12:00.000Z';
    store.apply.mockRejectedValueOnce(
      new PlanningHttpError(429, { kind: 'quota', retryAfterSeconds: 720, retryAt }),
    );

    expect(await list.submit('Yanis')).toBe(false);

    expect(list.refusal()).toEqual({ reason: 'limited', change: 'Yanis', retryAt });
  });

  it('réessayer vérifie d’abord que le changement n’a pas abouti', async () => {
    store.apply.mockImplementationOnce(async (_items, name) => {
      store.addRemotely(name);
      throw new TypeError('Failed to fetch');
    });
    store.read.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    expect(await list.submit('Yanis')).toBe(false);

    expect(await list.retry()).toBe(true);
    expect(store.apply).toHaveBeenCalledOnce();
    expect(list.items()).toEqual(['Camille', 'Yanis']);
  });

  it('BDD : un conflit relit la liste et n’écrase rien', async () => {
    store.addRemotely('Inès');
    store.apply.mockRejectedValueOnce(new PlanningHttpError(409));

    await list.submit('Yanis');

    expect(list.items()).toEqual(['Camille', 'Inès']);
    expect(list.refusal()).toEqual({ reason: 'conflict', change: 'Yanis' });
  });

  it('une session expirée ferme la session, sans proposer de réessayer', async () => {
    store.apply.mockRejectedValueOnce(new AuthenticationRequired());

    await list.submit('Yanis');

    expect(expire).toHaveBeenCalledOnce();
    expect(list.refusal()).toBeUndefined();
  });

  it('une réponse arrivée après le départ de la semaine ne change plus rien', async () => {
    const saving = list.submit('Yanis');
    abort.abort();
    await saving;

    expect(list.items()).toEqual(['Camille']);
  });
});
