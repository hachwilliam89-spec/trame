import {
  UnusableReferenceGenerationError,
  type ScheduleGeneration,
  type WeekPlanning,
} from '@trame/api/scheduling/domain';
import { FixedClock } from '@trame/platform/clock';
import { SequentialIdGenerator } from '@trame/platform/ids';
import { IdempotencyKey } from '@trame/platform/idempotency';
import { scheduleRequestedV1 } from '@trame/shared/contracts';
import { InMemoryScheduleGenerations, InMemoryWeekPlanningSource } from '../../testing';
import { IdempotencyKeyReusedError, ReferenceGenerationNotFoundError } from './generation.errors';
import { StartScheduleGeneration } from './start-schedule-generation';

const organizationId = '0190f0a0-0000-7000-8000-00000000000a';
const anotherOrganizationId = '0190f0a0-0000-7000-8000-00000000000b';
const SITE_ID = '0190f0a0-0000-7000-8000-0000000000d1';
const MONDAY = Temporal.PlainDate.from('2026-11-23');
const NEXT_MONDAY = MONDAY.add({ weeks: 1 });
const MORNING = '0190f0a0-0000-7000-8000-000000000011';
const FORKLIFT = '0190f0a0-0000-7000-8000-000000000021';
const CAMILLE = '0190f0a0-0000-7000-8000-000000000041';
const YANIS = '0190f0a0-0000-7000-8000-000000000042';
const clock = new FixedClock('2026-11-16T21:00:00Z');

function weekPlanning(weekStartsOn: Temporal.PlainDate): WeekPlanning {
  const contract = {
    weeklyMinutesMin: 0,
    weeklyMinutesMax: 2100,
    startsOn: Temporal.PlainDate.from('2026-01-05'),
    endsOn: undefined,
  };
  return {
    siteId: SITE_ID,
    weekStartsOn,
    timeZone: 'Europe/Paris',
    shifts: [
      {
        date: weekStartsOn,
        shiftTemplateId: MORNING,
        positionId: FORKLIFT,
        startsAt: Temporal.ZonedDateTime.from(`${weekStartsOn}T06:00[Europe/Paris]`).toInstant(),
        endsAt: Temporal.ZonedDateTime.from(`${weekStartsOn}T13:20[Europe/Paris]`).toInstant(),
        effectiveMinutes: 420,
        breaks: [],
        requiredSkillIds: [],
        requiredCount: 1,
      },
    ],
    employees: [
      { id: CAMILLE, qualifications: [], contracts: [contract] },
      { id: YANIS, qualifications: [], contracts: [contract] },
    ],
    absences: [],
    absenceValuations: [],
    employeesWithAbsenceToDefine: [],
    ruleLimits: {
      minimumDailyRestMinutes: 660,
      maximumDailyMinutes: 600,
      maximumWeeklyMinutes: 2880,
    },
  };
}

describe('Relancer au plus près d’une génération de référence (US-065)', () => {
  let generations: InMemoryScheduleGenerations;
  let start: StartScheduleGeneration;

  beforeEach(() => {
    generations = new InMemoryScheduleGenerations();
    const planning = new InMemoryWeekPlanningSource();
    planning.define(organizationId, weekPlanning(MONDAY));
    planning.define(organizationId, weekPlanning(NEXT_MONDAY));
    planning.define(anotherOrganizationId, weekPlanning(MONDAY));
    start = new StartScheduleGeneration(generations, planning, clock, new SequentialIdGenerator());
  });

  function launch(
    key: string,
    referenceGenerationId?: string,
    owner = organizationId,
    weekStartsOn = MONDAY,
  ): Promise<ScheduleGeneration> {
    return start.execute({
      organizationId: owner,
      siteId: SITE_ID,
      weekStartsOn,
      key: IdempotencyKey.of(key),
      referenceGenerationId,
    });
  }

  /** Une génération terminée où Yanis tient le shift du lundi matin. */
  async function solvedWithYanis(
    key = 'reference',
    owner = organizationId,
  ): Promise<ScheduleGeneration> {
    const generation = await launch(key, undefined, owner);
    generations.finish(generation.id, {
      status: 'OPTIMAL',
      schedule: {
        assignments: [{ shiftId: `2026-11-23/${MORNING}/${FORKLIFT}`, employeeId: YANIS }],
        shortfalls: [],
      },
    });
    return generation;
  }

  it('BDD : envoie au moteur les affectations de la génération affichée, en mode stable', async () => {
    const reference = await solvedWithYanis();

    const generation = await launch('stable', reference.id);

    expect(generation.referenceGenerationId).toBe(reference.id);
    expect(generation.problem.objective).toEqual({
      mode: 'STABLE',
      referenceAssignments: [{ shiftId: `2026-11-23/${MORNING}/${FORKLIFT}`, employeeId: YANIS }],
    });
    const message = scheduleRequestedV1.parse(generations.messages().at(-1));
    expect(message.payload.problem.objective).toEqual(generation.problem.objective);
  });

  it('sans référence, garde le mode standard', async () => {
    const generation = await launch('standard');

    expect(generation.referenceGenerationId).toBeUndefined();
    expect(generation.problem.objective).toEqual({ mode: 'STANDARD' });
  });

  it('BDD Isolation : la génération d’une autre organisation est introuvable, rien n’est lancé', async () => {
    const foreign = await solvedWithYanis('reference', anotherOrganizationId);
    const messagesBefore = generations.messages().length;

    await expect(launch('stable', foreign.id)).rejects.toThrow(ReferenceGenerationNotFoundError);
    expect(generations.messages()).toHaveLength(messagesBefore);
  });

  it('refuse une référence d’une autre semaine, sans rien lancer', async () => {
    const reference = await solvedWithYanis();
    const messagesBefore = generations.messages().length;

    await expect(launch('stable', reference.id, organizationId, NEXT_MONDAY)).rejects.toThrow(
      UnusableReferenceGenerationError,
    );
    expect(generations.messages()).toHaveLength(messagesBefore);
  });

  it('refuse une référence encore en cours de calcul', async () => {
    const running = await launch('running');
    generations.start(running.id);

    await expect(launch('stable', running.id)).rejects.toThrow(UnusableReferenceGenerationError);
  });

  it('Double clic : la même clé et la même référence rendent la génération d’origine', async () => {
    const reference = await solvedWithYanis();
    const first = await launch('stable', reference.id);

    expect(await launch('stable', reference.id)).toEqual(first);
  });

  it('refuse la même clé avec une autre référence, ou sans référence', async () => {
    const reference = await solvedWithYanis('first-reference');
    const other = await solvedWithYanis('second-reference');
    await launch('stable', reference.id);

    await expect(launch('stable', other.id)).rejects.toThrow(IdempotencyKeyReusedError);
    await expect(launch('stable')).rejects.toThrow(IdempotencyKeyReusedError);
  });
});
