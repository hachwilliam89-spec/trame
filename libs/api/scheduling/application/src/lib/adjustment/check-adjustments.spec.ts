import type { ScheduleGeneration } from '@trame/api/scheduling/domain';
import { IdempotencyKey } from '@trame/platform/idempotency';
import type { ScheduleOutcomeV1, SchedulingProblemV1 } from '@trame/shared/contracts';
import {
  InMemoryAdjustmentChecker,
  InMemoryScheduleDrafts,
  InMemoryScheduleGenerations,
} from '../../testing';
import { ScheduleGenerationNotFoundError } from '../generation/generation.errors';
import { AdjustmentCheckUnavailableError, NoScheduleToAdjustError } from './adjustment.errors';
import { CheckAdjustments } from './check-adjustments';

const organizationId = '0190f0a0-0000-7000-8000-00000000000a';
const anotherOrganizationId = '0190f0a0-0000-7000-8000-00000000000b';
const GENERATION_ID = '0190f0a0-0000-7000-8000-0000000000e1';
const CAMILLE = '0190f0a0-0000-7000-8000-000000000041';
const YANIS = '0190f0a0-0000-7000-8000-000000000042';
const MONDAY_MORNING = '2026-11-23/matin';

const problem: SchedulingProblemV1 = {
  weekStartsOn: '2026-11-23',
  timeZone: 'Europe/Paris',
  shifts: [],
  employees: [],
  rules: [{ id: 'UN_SEUL_SHIFT' }],
  objective: { mode: 'STANDARD' },
};
const assignments = [{ shiftId: MONDAY_MORNING, employeeId: CAMILLE }];
const giveToYanis = {
  removed: assignments,
  added: [{ shiftId: MONDAY_MORNING, employeeId: YANIS }],
};

describe('Vérifier des ajustements à la main (US-070)', () => {
  let generations: InMemoryScheduleGenerations;
  let checker: InMemoryAdjustmentChecker;
  let checkAdjustments: CheckAdjustments;

  beforeEach(async () => {
    generations = new InMemoryScheduleGenerations();
    checker = new InMemoryAdjustmentChecker();
    checkAdjustments = new CheckAdjustments(generations, new InMemoryScheduleDrafts(), checker);
    const createdAt = Temporal.Instant.from('2026-11-16T21:00:00Z');
    const generation: ScheduleGeneration = {
      id: GENERATION_ID,
      organizationId,
      siteId: '0190f0a0-0000-7000-8000-0000000000d1',
      weekStartsOn: Temporal.PlainDate.from('2026-11-23'),
      status: 'QUEUED',
      problem,
      parameters: { timeLimitSeconds: 30, workers: 1, seed: 0 },
      excludedEmployees: [],
      absenceValuations: [],
      warnings: [],
      createdAt,
    };
    await generations.register({
      generation,
      key: IdempotencyKey.of('request-1'),
      message: {
        id: '0190f0a0-0000-7000-8000-0000000000f1',
        organizationId,
        type: 'scheduling.schedule-requested.v1',
        occurredAt: createdAt.toString(),
        payload: { generationId: GENERATION_ID, problem, parameters: generation.parameters },
      },
    });
  });

  function finish(result: ScheduleOutcomeV1['result']): void {
    generations.finish(GENERATION_ID, result);
  }
  function check(owner = organizationId) {
    return checkAdjustments.execute({
      organizationId: owner,
      generationId: GENERATION_ID,
      adjustments: [giveToYanis],
    });
  }

  it('envoie au moteur l’instantané du planning affiché, et rend son verdict', async () => {
    finish({ status: 'OPTIMAL', schedule: { assignments, shortfalls: [] } });

    const result = await check();

    expect(checker.requests).toEqual([{ problem, assignments, adjustments: [giveToYanis] }]);
    expect(result.checks).toHaveLength(1);
    expect(result.checks[0]?.accepted).toBe(true);
  });

  it('ignore la génération d’une autre organisation, sans appeler le moteur', async () => {
    finish({ status: 'OPTIMAL', schedule: { assignments, shortfalls: [] } });

    await expect(check(anotherOrganizationId)).rejects.toThrow(ScheduleGenerationNotFoundError);
    expect(checker.requests).toEqual([]);
  });

  it('refuse d’ajuster une génération en attente ou sans planning', async () => {
    await expect(check()).rejects.toThrow(NoScheduleToAdjustError);

    finish({ status: 'UNKNOWN', schedule: null });

    await expect(check()).rejects.toThrow(NoScheduleToAdjustError);
    expect(checker.requests).toEqual([]);
  });

  it('laisse remonter l’indisponibilité du moteur, sans inventer de verdict', async () => {
    finish({ status: 'FEASIBLE', schedule: { assignments, shortfalls: [] } });
    checker.failWith(new AdjustmentCheckUnavailableError());

    await expect(check()).rejects.toThrow(AdjustmentCheckUnavailableError);
  });
});
