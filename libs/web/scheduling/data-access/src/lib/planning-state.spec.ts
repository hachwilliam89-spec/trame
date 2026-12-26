import { problemTypes } from '@trame/shared/contracts/problem-types';
import type {
  ScheduleGenerationProgressV1,
  ScheduleGenerationV1,
} from '@trame/shared/contracts/scheduling';
import {
  AuthenticationRequired,
  type DemoRefusal,
  type WebIdentity,
} from '@trame/web/auth/data-access';
import type { PlanningGateway } from './gateways';
import { PlanningHttpError } from './api-client';
import { PlanningState } from './planning-state';

const SITE = '0190f0a0-0000-7000-8000-0000000000d1';
const SKILL = '0190f0a0-0000-7000-8000-0000000000c3';
const MONDAY = '2026-11-23';
const manager: WebIdentity = { subject: 'manager-A', organizationId: 'org-A', roles: ['manager'] };

type Result = 'OPTIMAL' | 'INFEASIBLE';

/** Génération réduite à ce que la façade lit : la façade ne revalide pas l'API. */
function generation(
  id: string,
  status: ScheduleGenerationV1['status'],
  result?: Result,
): ScheduleGenerationV1 {
  const schedule = { assignments: [], shortfalls: [] };
  const outcome =
    result === undefined
      ? undefined
      : {
          result:
            result === 'OPTIMAL'
              ? { status: result, schedule }
              : { status: result, schedule: null },
          checkedRules: ['UN_SEUL_SHIFT'],
          solveSeconds: 0.2,
        };
  return { id, siteId: SITE, weekStartsOn: MONDAY, status, outcome } as ScheduleGenerationV1;
}

function progress(
  generationId: string,
  status: 'RUNNING' | 'SUCCEEDED',
): ScheduleGenerationProgressV1 {
  return {
    id: `${generationId}-${status}`,
    generationId,
    sequence: status === 'RUNNING' ? 1 : 2,
    occurredAt: '2026-11-17T10:00:00Z',
    status,
  };
}

/** API simulée : chaque méthode est un `vi.fn` que le test règle. */
function fakeGateway() {
  return {
    site: vi.fn(async () => ({ id: SITE, name: 'Entrepôt de démonstration' })),
    positions: vi.fn(async () => []),
    skills: vi.fn(async () => [{ id: SKILL, name: 'CACES R489 catégorie 3' }]),
    shiftTemplates: vi.fn(async () => []),
    employees: vi.fn(async () => []),
    week: vi.fn(async () => ({ latestAttempt: null, latestSchedule: null })),
    generation: vi.fn(),
    start: vi.fn(),
    follow: vi.fn(async () => undefined),
  };
}

describe('État du planning d’une semaine', () => {
  let gateway: ReturnType<typeof fakeGateway>;
  let keys: string[];
  let state: PlanningState;

  beforeEach(async () => {
    gateway = fakeGateway();
    keys = ['clé-1', 'clé-2', 'clé-3'];
    state = new PlanningState(gateway as unknown as PlanningGateway, () => keys.shift() ?? 'clé-?');
    await state.identify(manager);
  });

  it('ouvre la semaine : catalogue du site, dernier essai et dernier planning exploitable', async () => {
    const shown = generation('A', 'SUCCEEDED', 'OPTIMAL');
    const failed = generation('B', 'SUCCEEDED', 'INFEASIBLE');
    gateway.week.mockResolvedValue({ latestAttempt: failed, latestSchedule: shown });

    await state.open(SITE, MONDAY);

    expect(state.phase()).toBe('ready');
    expect(state.catalog()?.site.name).toBe('Entrepôt de démonstration');
    expect(state.catalog()?.skills.map((skill) => skill.name)).toEqual(['CACES R489 catégorie 3']);
    expect(state.latestAttempt()).toBe(failed);
    expect(state.latestSchedule()).toBe(shown);
    expect(gateway.week).toHaveBeenCalledWith(SITE, MONDAY, expect.any(AbortSignal));
    expect(gateway.follow).not.toHaveBeenCalled();
  });

  it('reprend le suivi d’un calcul en cours, puis relit la génération à la fin du flux (204 compris)', async () => {
    gateway.week.mockResolvedValue({
      latestAttempt: generation('A', 'RUNNING'),
      latestSchedule: null,
    });
    gateway.generation.mockResolvedValue(generation('A', 'SUCCEEDED', 'OPTIMAL'));

    await state.open(SITE, MONDAY);

    expect(gateway.follow).toHaveBeenCalledWith('A', expect.any(Function), expect.any(AbortSignal));
    expect(gateway.generation).toHaveBeenCalledWith('A', expect.any(AbortSignal));
    expect(state.latestAttempt()?.status).toBe('SUCCEEDED');
    expect(state.latestSchedule()?.id).toBe('A');
    expect(state.request()).toBe('idle');
  });

  it('affiche la progression reçue pendant le calcul', async () => {
    gateway.start.mockResolvedValue(generation('A', 'QUEUED'));
    const seen: string[] = [];
    gateway.follow.mockImplementation(async (_id, receive) => {
      receive(progress('A', 'RUNNING'));
      seen.push(state.latestAttempt()?.status ?? '');
    });
    gateway.generation.mockResolvedValue(generation('A', 'SUCCEEDED', 'OPTIMAL'));
    await state.open(SITE, MONDAY);

    await state.generate();

    expect(seen).toEqual(['RUNNING']);
    expect(gateway.start).toHaveBeenCalledWith(
      { siteId: SITE, weekStartsOn: MONDAY },
      'clé-1',
      expect.any(AbortSignal),
    );
  });

  it('garde le planning précédent quand un nouvel essai ne trouve pas de planning', async () => {
    const previous = generation('A', 'SUCCEEDED', 'OPTIMAL');
    gateway.week.mockResolvedValue({ latestAttempt: previous, latestSchedule: previous });
    gateway.start.mockResolvedValue(generation('B', 'QUEUED'));
    gateway.generation.mockResolvedValue(generation('B', 'SUCCEEDED', 'INFEASIBLE'));
    await state.open(SITE, MONDAY);

    await state.generate();

    expect(state.latestAttempt()?.id).toBe('B');
    expect(state.latestAttempt()?.outcome?.result.status).toBe('INFEASIBLE');
    expect(state.latestSchedule()).toBe(previous);
  });

  it('remplace le planning affiché par celui d’un nouvel essai réussi', async () => {
    const previous = generation('A', 'SUCCEEDED', 'OPTIMAL');
    gateway.week.mockResolvedValue({ latestAttempt: previous, latestSchedule: previous });
    gateway.start.mockResolvedValue(generation('B', 'QUEUED'));
    gateway.generation.mockResolvedValue(generation('B', 'SUCCEEDED', 'OPTIMAL'));
    await state.open(SITE, MONDAY);

    await state.generate();

    expect(state.latestSchedule()?.id).toBe('B');
  });

  it('BDD : optimiser part du planning affiché, pas du dernier essai sans planning (US-094)', async () => {
    const shown = generation('A', 'SUCCEEDED', 'OPTIMAL');
    const failed = generation('B', 'SUCCEEDED', 'INFEASIBLE');
    gateway.week.mockResolvedValue({ latestAttempt: failed, latestSchedule: shown });
    gateway.start.mockResolvedValue(generation('C', 'SUCCEEDED', 'OPTIMAL'));
    await state.open(SITE, MONDAY);

    await state.generate();

    expect(gateway.start).toHaveBeenCalledWith(
      { siteId: SITE, weekStartsOn: MONDAY, referenceGenerationId: 'A' },
      'clé-1',
      expect.any(AbortSignal),
    );
  });

  it('BDD : le calcul est en cours jusqu’à son issue, même suivi coupé ou réponse perdue (US-094)', async () => {
    const seen: boolean[] = [];
    gateway.start.mockImplementation(async () => {
      seen.push(state.isCalculating());
      return generation('A', 'QUEUED');
    });
    gateway.generation.mockResolvedValueOnce(generation('A', 'RUNNING'));
    await state.open(SITE, MONDAY);
    expect(state.isCalculating()).toBe(false);

    await state.generate();
    seen.push(state.isCalculating());
    gateway.generation.mockResolvedValueOnce(generation('A', 'SUCCEEDED', 'OPTIMAL'));
    await state.resume();

    expect(seen).toEqual([true, true]);
    expect(state.isCalculating()).toBe(false);
    gateway.start.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await state.generate();
    expect(state.request()).toBe('lost');
    expect(state.isCalculating()).toBe(true);
  });

  it('retente avec la même clé quand la réponse au lancement se perd, puis en prend une nouvelle', async () => {
    gateway.start.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    gateway.start.mockResolvedValue(generation('A', 'QUEUED'));
    gateway.generation.mockResolvedValue(generation('A', 'SUCCEEDED', 'OPTIMAL'));
    await state.open(SITE, MONDAY);

    await state.generate();
    expect(state.request()).toBe('lost');
    await state.generate();
    await state.generate();

    const usedKeys = gateway.start.mock.calls.map((call) => call[1]);
    expect(usedKeys).toEqual(['clé-1', 'clé-1', 'clé-2']);
  });

  it('retente avec la même clé après un délai dépassé côté passerelle', async () => {
    const previous = generation('A', 'SUCCEEDED', 'OPTIMAL');
    gateway.week.mockResolvedValue({ latestAttempt: previous, latestSchedule: previous });
    gateway.start.mockRejectedValueOnce(new PlanningHttpError(504));
    gateway.start.mockResolvedValue(generation('B', 'SUCCEEDED', 'OPTIMAL'));
    await state.open(SITE, MONDAY);

    await state.generate();

    expect(state.request()).toBe('lost');
    expect(state.latestSchedule()).toBe(previous);
    await state.generate();
    expect(gateway.start.mock.calls.map((call) => call[1])).toEqual(['clé-1', 'clé-1']);
    expect(state.latestSchedule()?.id).toBe('B');
  });

  it('attend le résultat complet avant d’afficher une issue reçue par le flux', async () => {
    const previous = generation('A', 'SUCCEEDED', 'OPTIMAL');
    gateway.week.mockResolvedValue({ latestAttempt: previous, latestSchedule: previous });
    gateway.start.mockResolvedValue(generation('B', 'RUNNING'));
    gateway.follow.mockImplementation(async (_id, receive) => receive(progress('B', 'SUCCEEDED')));
    const result = Promise.withResolvers<ScheduleGenerationV1>();
    gateway.generation.mockReturnValue(result.promise);
    await state.open(SITE, MONDAY);

    const generated = state.generate();
    await vi.waitFor(() => expect(gateway.generation).toHaveBeenCalledOnce());

    expect(state.request()).toBe('reading-result');
    expect(state.latestAttempt()?.status).toBe('RUNNING');
    expect(state.latestSchedule()).toBe(previous);
    await state.generate();
    expect(gateway.start).toHaveBeenCalledOnce();

    result.resolve(generation('B', 'SUCCEEDED', 'INFEASIBLE'));
    await generated;
    expect(state.latestAttempt()?.outcome?.result.status).toBe('INFEASIBLE');
    expect(state.request()).toBe('idle');
    expect(state.latestSchedule()).toBe(previous);
  });

  it('garde le planning sur un 503 du résultat et reprend le suivi sans recréer de calcul', async () => {
    const previous = generation('A', 'SUCCEEDED', 'OPTIMAL');
    gateway.week.mockResolvedValue({ latestAttempt: previous, latestSchedule: previous });
    gateway.start.mockResolvedValue(generation('B', 'RUNNING'));
    gateway.follow.mockImplementation(async (_id, receive) => receive(progress('B', 'SUCCEEDED')));
    gateway.generation.mockRejectedValueOnce(new PlanningHttpError(503));
    gateway.generation.mockResolvedValue(generation('B', 'SUCCEEDED', 'OPTIMAL'));
    await state.open(SITE, MONDAY);

    await state.generate();

    expect(state.phase()).toBe('ready');
    expect(state.request()).toBe('interrupted');
    expect(state.latestSchedule()).toBe(previous);

    await state.resume();
    expect(gateway.start).toHaveBeenCalledOnce();
    expect(state.request()).toBe('idle');
    expect(state.latestSchedule()?.id).toBe('B');
  });

  it('signale un calcul dont le suivi s’est coupé avant son issue', async () => {
    gateway.start.mockResolvedValue(generation('A', 'QUEUED'));
    gateway.generation.mockResolvedValue(generation('A', 'RUNNING'));
    await state.open(SITE, MONDAY);

    await state.generate();

    expect(state.request()).toBe('interrupted');
    expect(state.latestAttempt()?.status).toBe('RUNNING');
  });

  it('reprend un suivi coupé sans lancer de nouveau calcul', async () => {
    gateway.start.mockResolvedValue(generation('A', 'QUEUED'));
    gateway.generation.mockResolvedValueOnce(generation('A', 'RUNNING'));
    gateway.generation.mockResolvedValue(generation('A', 'SUCCEEDED', 'OPTIMAL'));
    await state.open(SITE, MONDAY);
    await state.generate();

    await state.generate();
    expect(gateway.start).toHaveBeenCalledOnce();
    await state.resume();

    expect(gateway.follow).toHaveBeenCalledTimes(2);
    expect(state.request()).toBe('idle');
    expect(state.latestSchedule()?.id).toBe('A');
  });

  it('garde l’écran quand la relecture après le flux échoue sur une coupure réseau', async () => {
    const previous = generation('A', 'SUCCEEDED', 'OPTIMAL');
    gateway.week.mockResolvedValue({ latestAttempt: previous, latestSchedule: previous });
    gateway.start.mockResolvedValue(generation('B', 'QUEUED'));
    gateway.generation.mockRejectedValue(new TypeError('Failed to fetch'));
    await state.open(SITE, MONDAY);

    await state.generate();

    expect(state.phase()).toBe('ready');
    expect(state.request()).toBe('interrupted');
    expect(state.latestSchedule()).toBe(previous);
  });

  it('garde l’écran quand la relecture d’un calcul repris à l’ouverture échoue', async () => {
    const previous = generation('A', 'SUCCEEDED', 'OPTIMAL');
    gateway.week.mockResolvedValue({
      latestAttempt: generation('B', 'RUNNING'),
      latestSchedule: previous,
    });
    gateway.generation.mockRejectedValue(new TypeError('Failed to fetch'));

    await state.open(SITE, MONDAY);

    expect(state.phase()).toBe('ready');
    expect(state.request()).toBe('interrupted');
    expect(state.latestSchedule()).toBe(previous);
  });

  it.each([
    [new PlanningHttpError(403), 'forbidden'],
    [new PlanningHttpError(404), 'missing'],
    [new PlanningHttpError(503), 'unavailable'],
    [new AuthenticationRequired(), 'expired'],
  ])('traduit un échec de lecture (%s) en état %s', async (error, phase) => {
    gateway.site.mockRejectedValue(error);

    await state.open(SITE, MONDAY);

    expect(state.phase()).toBe(phase);
    expect(state.catalog()).toBeUndefined();
  });

  describe('limites de la démonstration (US-021)', () => {
    const quota: DemoRefusal = {
      kind: 'quota',
      retryAfterSeconds: 720,
      retryAt: '2026-12-24T12:12:00.000Z',
    };

    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('annonce le quota sans perdre le planning, puis le lève à l’heure dite', async () => {
      const shown = generation('A', 'SUCCEEDED', 'OPTIMAL');
      gateway.week.mockResolvedValue({ latestAttempt: shown, latestSchedule: shown });
      gateway.start.mockRejectedValueOnce(new PlanningHttpError(429, quota));
      await state.open(SITE, MONDAY);

      await state.generate();

      expect(state.request()).toBe('limited');
      expect(state.limit()).toEqual(quota);
      expect(state.isCalculating()).toBe(false);
      expect(state.latestSchedule()).toBe(shown);
      vi.advanceTimersByTime(719_000);
      expect(state.request()).toBe('limited');
      vi.advanceTimersByTime(1_000);
      expect(state.request()).toBe('idle');
      expect(state.limit()).toBeUndefined();
    });

    it('n’efface pas un calcul relancé avant la fin du délai', async () => {
      const capacity: DemoRefusal = { kind: 'capacity', retryAfterSeconds: 60, retryAt: undefined };
      gateway.start.mockRejectedValueOnce(new PlanningHttpError(503, capacity));
      gateway.start.mockRejectedValueOnce(new TypeError('Failed to fetch'));
      await state.open(SITE, MONDAY);
      await state.generate();

      await state.generate();
      vi.advanceTimersByTime(60_000);

      expect(state.request()).toBe('lost');
      expect(state.limit()).toBeUndefined();
    });

    it('ouvre le planning à un visiteur', async () => {
      await state.identify({ subject: 'v', organizationId: 'o', roles: ['demo-visitor'] });
      await state.open(SITE, MONDAY);

      expect(state.phase()).toBe('ready');
    });
  });

  it('refuse un lancement que l’API rejette (422), sans retenter la même clé', async () => {
    gateway.start.mockRejectedValueOnce(new PlanningHttpError(422));
    gateway.start.mockResolvedValue(generation('A', 'SUCCEEDED', 'OPTIMAL'));
    await state.open(SITE, MONDAY);

    await state.generate();
    expect(state.request()).toBe('rejected');
    await state.generate();

    expect(gateway.start.mock.calls.map((call) => call[1])).toEqual(['clé-1', 'clé-2']);
  });

  it('ouvre la semaine demandée avant que le compte soit connu, dès qu’il l’est', async () => {
    const early = new PlanningState(gateway as unknown as PlanningGateway, () => 'clé');

    await early.open(SITE, MONDAY);
    expect(gateway.site).not.toHaveBeenCalled();
    await early.identify(manager);
    await vi.waitFor(() => expect(early.phase()).toBe('ready'));

    expect(gateway.week).toHaveBeenCalledWith(SITE, MONDAY, expect.any(AbortSignal));
  });

  it('n’ouvre rien pour un salarié, et vide tout au changement de compte', async () => {
    gateway.week.mockResolvedValue({
      latestAttempt: generation('A', 'SUCCEEDED', 'OPTIMAL'),
      latestSchedule: generation('A', 'SUCCEEDED', 'OPTIMAL'),
    });
    await state.open(SITE, MONDAY);

    await state.identify({ ...manager, subject: 'employee-A', roles: ['employee'] });

    expect(state.phase()).toBe('forbidden');
    expect(state.latestSchedule()).toBeNull();
    expect(state.catalog()).toBeUndefined();
    await state.open(SITE, MONDAY);
    expect(gateway.site).toHaveBeenCalledOnce();
  });

  describe('Ajustements à la main (US-073)', () => {
    const shown = generation('A', 'SUCCEEDED', 'OPTIMAL');

    beforeEach(async () => {
      gateway.week.mockResolvedValue({ latestAttempt: shown, latestSchedule: shown } as never);
      await state.open(SITE, MONDAY);
    });

    it('BDD Relancer le calcul : demande confirmation sans rien perdre à l’écran', async () => {
      const problem = { type: problemTypes.adjustmentsWouldBeLost };
      gateway.start.mockRejectedValueOnce(new PlanningHttpError(409, undefined, problem));

      await state.generate();

      expect(state.request()).toBe('unconfirmed');
      expect(state.isCalculating()).toBe(false);
      expect(state.latestSchedule()).toBe(shown);
    });

    it('abandonne les ajustements une fois confirmé, avec une nouvelle clé', async () => {
      state.askToAbandonAdjustments();
      gateway.start.mockResolvedValue(generation('B', 'SUCCEEDED', 'OPTIMAL'));

      await state.generate({ abandonAdjustments: true });

      expect(gateway.start).toHaveBeenCalledWith(
        {
          siteId: SITE,
          weekStartsOn: MONDAY,
          referenceGenerationId: 'A',
          abandonAdjustments: true,
        },
        'clé-1',
        expect.any(AbortSignal),
      );
      expect(state.latestSchedule()?.id).toBe('B');
    });

    it('garde les ajustements si le manager renonce', () => {
      state.askToAbandonAdjustments();
      expect(state.request()).toBe('unconfirmed');

      state.keepAdjustments();

      expect(state.request()).toBe('idle');
      expect(gateway.start).not.toHaveBeenCalled();
    });
  });
});
