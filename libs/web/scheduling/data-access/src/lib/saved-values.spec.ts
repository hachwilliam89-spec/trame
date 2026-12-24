import { AuthenticationRequired } from '@trame/web/auth/data-access';
import { PlanningHttpError } from './planning-api';
import { SavedValues, type ScenarioValues, type ValueStore } from './saved-values';

interface Table {
  revision: number;
  counts: Record<string, number>;
}

function tableOf(revision: number, counts: Record<string, number>): Table {
  return { revision, counts };
}

/** Table distante simulée : elle applique chaque écriture, sauf si le test en décide autrement. */
function fakeStore() {
  return {
    read: vi.fn(async (_signal: AbortSignal) => tableOf(1, { samedi: 3, lundi: 2 })),
    write: vi.fn(async (revision: number, values: ScenarioValues, _signal: AbortSignal) =>
      tableOf(revision + 1, Object.fromEntries(values)),
    ),
    valuesOf: (table: Table): ScenarioValues => new Map(Object.entries(table.counts)),
  } satisfies ValueStore<Table>;
}

/** Une réponse que le test libère quand il le décide. */
function deferred<Value>() {
  let resolve: (value: Value) => void = () => undefined;
  const promise = new Promise<Value>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

describe('Valeurs enregistrées aussitôt (US-094)', () => {
  let store: ReturnType<typeof fakeStore>;
  let abort: AbortController;
  let expire: ReturnType<typeof vi.fn<() => void>>;
  let table: SavedValues<Table>;

  beforeEach(() => {
    store = fakeStore();
    abort = new AbortController();
    expire = vi.fn<() => void>();
    table = new SavedValues(tableOf(1, { samedi: 3, lundi: 2 }), store, abort.signal, expire);
  });

  it('enregistre toute la table avec la révision lue, puis repart de la révision rendue', async () => {
    await table.change('samedi', 2);
    await table.change('lundi', 1);

    expect(store.write.mock.calls.map(([revision, values]) => [revision, [...values]])).toEqual([
      [
        1,
        [
          ['samedi', 2],
          ['lundi', 2],
        ],
      ],
      [
        2,
        [
          ['samedi', 2],
          ['lundi', 1],
        ],
      ],
    ]);
    expect(table.saved().get('samedi')).toBe(2);
    expect(table.saving()).toBe(false);
  });

  it('montre la valeur choisie tout de suite, mais ne la compte enregistrée qu’à la réponse', async () => {
    const answer = deferred<Table>();
    store.write.mockReturnValueOnce(answer.promise);

    const saving = table.change('samedi', 2);

    expect(table.values().get('samedi')).toBe(2);
    expect(table.saved().get('samedi')).toBe(3);
    expect(table.saving()).toBe(true);
    answer.resolve(tableOf(2, { samedi: 2, lundi: 2 }));
    await saving;
    expect(table.saved().get('samedi')).toBe(2);
  });

  it('enregistre aussi une autre valeur passée à 0 pendant un enregistrement', async () => {
    const answer = deferred<Table>();
    store.write.mockReturnValueOnce(answer.promise);

    const saving = table.change('samedi', 1);
    void table.change('lundi', 0);
    answer.resolve(tableOf(2, { samedi: 1, lundi: 2 }));
    await saving;

    expect(store.write).toHaveBeenCalledTimes(2);
    expect(table.saved().get('samedi')).toBe(1);
    expect(table.saved().get('lundi')).toBe(0);
    expect(table.refusal()).toBeUndefined();
  });

  it('regroupe les clics faits pendant un enregistrement : une écriture à la fois, la dernière valeur gagne', async () => {
    const answer = deferred<Table>();
    store.write.mockReturnValueOnce(answer.promise);

    const saving = table.change('samedi', 4);
    void table.change('samedi', 5);
    void table.change('samedi', 6);
    expect(store.write).toHaveBeenCalledTimes(1);
    answer.resolve(tableOf(2, { samedi: 4, lundi: 2 }));
    await saving;

    expect(store.write).toHaveBeenCalledTimes(2);
    expect(store.write.mock.calls[1]?.[0]).toBe(2);
    expect(table.saved().get('samedi')).toBe(6);
  });

  it('BDD : modifiée ailleurs, la table est relue, rien n’est écrasé et la valeur peut être remise', async () => {
    store.write.mockRejectedValueOnce(new PlanningHttpError(409));
    store.read.mockResolvedValueOnce(tableOf(7, { samedi: 4, lundi: 2 }));

    await table.change('samedi', 2);

    expect(store.write).toHaveBeenCalledTimes(1);
    expect(table.values().get('samedi')).toBe(4);
    expect(table.refusal()?.reason).toBe('conflict');
    expect([...(table.refusal()?.values ?? [])]).toEqual([['samedi', 2]]);

    await table.retry();

    expect(store.write.mock.calls[1]?.[0]).toBe(7);
    expect(table.saved().get('samedi')).toBe(2);
    expect(table.refusal()).toBeUndefined();
  });

  it('BDD : connexion perdue, la valeur enregistrée reste affichée et la modification se réessaie', async () => {
    store.write.mockRejectedValueOnce(new TypeError('Failed to fetch'));

    await table.change('samedi', 2);

    expect(table.values().get('samedi')).toBe(3);
    expect(table.saved().get('samedi')).toBe(3);
    expect(table.refusal()?.reason).toBe('failed');
    await table.retry();
    expect(table.saved().get('samedi')).toBe(2);
  });

  it('ne propose rien quand l’enregistrement avait abouti malgré la réponse perdue', async () => {
    store.write.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await table.change('samedi', 2);
    store.write.mockRejectedValueOnce(new PlanningHttpError(409));
    store.read.mockResolvedValueOnce(tableOf(2, { samedi: 2, lundi: 2 }));

    await table.retry();

    expect(table.saved().get('samedi')).toBe(2);
    expect(table.refusal()).toBeUndefined();
  });

  it('garde l’heure où réessayer quand le quota de modifications est atteint (US-021)', async () => {
    store.write.mockRejectedValueOnce(
      new PlanningHttpError(429, {
        kind: 'quota',
        retryAfterSeconds: 720,
        retryAt: '2026-12-24T12:12:00.000Z',
      }),
    );

    await table.change('samedi', 5);

    expect(table.refusal()).toEqual({
      reason: 'limited',
      values: new Map([['samedi', 5]]),
      retryAt: '2026-12-24T12:12:00.000Z',
    });
  });

  it('distingue la valeur que l’API refuse d’une panne', async () => {
    store.write.mockRejectedValueOnce(new PlanningHttpError(400));

    await table.change('samedi', 2);

    expect(table.refusal()?.reason).toBe('refused');
    expect(table.saved().get('samedi')).toBe(3);
  });

  it('oublie la valeur refusée quand la même case est modifiée à nouveau', async () => {
    store.write.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await table.change('samedi', 2);

    await table.change('samedi', 4);

    expect(table.refusal()).toBeUndefined();
    expect(table.saved().get('samedi')).toBe(4);
  });

  it('garde la valeur refusée d’une case quand une autre s’enregistre', async () => {
    store.write.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await table.change('samedi', 2);

    await table.change('lundi', 1);

    expect([...(table.refusal()?.values ?? [])]).toEqual([['samedi', 2]]);
    expect(table.saved().get('lundi')).toBe(1);
  });

  it('signale la session expirée sans proposer de réessayer', async () => {
    store.write.mockRejectedValueOnce(new AuthenticationRequired());

    await table.change('samedi', 2);

    expect(expire).toHaveBeenCalledOnce();
    expect(table.refusal()).toBeUndefined();
  });

  it('ignore une réponse arrivée après l’abandon de la semaine', async () => {
    const answer = deferred<Table>();
    store.write.mockReturnValueOnce(answer.promise);
    const saving = table.change('samedi', 2);

    abort.abort();
    answer.resolve(tableOf(2, { samedi: 2, lundi: 2 }));
    await saving;

    expect(table.saved().get('samedi')).toBe(3);
  });
});
