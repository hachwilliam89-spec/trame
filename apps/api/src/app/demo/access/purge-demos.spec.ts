import { FixedClock } from '@trame/platform/clock';
import { DemoPurgeSchedule } from './demo-purge-schedule';
import { type DemoPurge, PurgeDemos } from './purge-demos';

const clock = new FixedClock('2026-12-25T10:05:00Z');

function demosWith(purge: DemoPurge['purge']): DemoPurge {
  return {
    retireExpiredSessions: () => Promise.resolve(),
    forgetExpiredAuthorizations: () => Promise.resolve(),
    listDue: () => Promise.resolve(['a', 'b', 'c']),
    purge,
  };
}

describe('PurgeDemos (US-021)', () => {
  it('continue après l’échec d’une organisation, et le signale', async () => {
    const demos = demosWith((organizationId) =>
      organizationId === 'b' ? Promise.reject(new Error('panne')) : Promise.resolve(true),
    );

    await expect(new PurgeDemos(demos, clock).execute()).resolves.toEqual({ purged: 2, failed: 1 });
  });
});

describe('purge périodique', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('passe au démarrage puis toutes les dix minutes, même après une panne, jusqu’à l’arrêt', async () => {
    const execute = vi
      .spyOn(PurgeDemos.prototype, 'execute')
      .mockRejectedValueOnce(new Error('base injoignable'))
      .mockResolvedValue({ purged: 0, failed: 0 });
    const schedule = new DemoPurgeSchedule(
      new PurgeDemos(
        demosWith(() => Promise.resolve(true)),
        clock,
      ),
    );

    schedule.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(0);
    expect(execute).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(execute).toHaveBeenCalledTimes(2);

    await schedule.onModuleDestroy();
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(execute).toHaveBeenCalledTimes(2);
  });
});
