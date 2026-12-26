import type { WeekPlanning } from '@trame/api/scheduling/domain';
import { FixedClock } from '@trame/platform/clock';
import { IdempotencyKey } from '@trame/platform/idempotency';
import { SequentialIdGenerator } from '@trame/platform/ids';
import {
  InMemoryAdjustmentChecker,
  InMemoryScheduleDrafts,
  InMemoryScheduleGenerations,
  InMemoryWeekPlanningSource,
} from '../../testing';
import { StartScheduleGeneration } from '../generation/start-schedule-generation';
import { AdjustSchedule } from './adjust-schedule';
import { GetCurrentPlanning } from './get-current-planning';

const organizationId = '0190f0a0-0000-7000-8000-00000000000a';
const anotherOrganizationId = '0190f0a0-0000-7000-8000-00000000000b';
const siteId = '0190f0a0-0000-7000-8000-0000000000d1';
const CAMILLE = '0190f0a0-0000-7000-8000-000000000041';
const TEMPLATE = '0190f0a0-0000-7000-8000-000000000011';
const POSITION = '0190f0a0-0000-7000-8000-000000000021';
const weekStartsOn = Temporal.PlainDate.from('2026-11-23');
const withCamille = { shiftId: `2026-11-23/${TEMPLATE}/${POSITION}`, employeeId: CAMILLE };

const week: WeekPlanning = {
  siteId,
  weekStartsOn,
  timeZone: 'Europe/Paris',
  shifts: [
    {
      date: weekStartsOn,
      shiftTemplateId: TEMPLATE,
      positionId: POSITION,
      startsAt: Temporal.Instant.from('2026-11-23T05:00:00Z'),
      endsAt: Temporal.Instant.from('2026-11-23T12:20:00Z'),
      effectiveMinutes: 420,
      breaks: [],
      requiredSkillIds: [],
      requiredCount: 1,
    },
  ],
  employees: [
    {
      id: CAMILLE,
      qualifications: [],
      contracts: [
        {
          weeklyMinutesMin: 0,
          weeklyMinutesMax: 2100,
          startsOn: Temporal.PlainDate.from('2026-01-05'),
          endsOn: undefined,
        },
      ],
    },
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

describe('Planning d’une semaine tel qu’il est affiché (#168)', () => {
  let generations: InMemoryScheduleGenerations;
  let source: InMemoryWeekPlanningSource;
  let start: StartScheduleGeneration;
  let adjustSchedule: AdjustSchedule;
  let getCurrentPlanning: GetCurrentPlanning;
  let clock: FixedClock;

  beforeEach(() => {
    clock = new FixedClock('2026-11-17T10:00:00Z');
    generations = new InMemoryScheduleGenerations();
    const drafts = new InMemoryScheduleDrafts();
    source = new InMemoryWeekPlanningSource();
    source.define(organizationId, week);
    start = new StartScheduleGeneration(generations, source, clock, new SequentialIdGenerator());
    adjustSchedule = new AdjustSchedule(
      generations,
      drafts,
      source,
      new InMemoryAdjustmentChecker(),
      clock,
    );
    getCurrentPlanning = new GetCurrentPlanning(generations, drafts, source);
  });

  async function launch(key: string): Promise<string> {
    const generation = await start.execute({
      organizationId,
      siteId,
      weekStartsOn,
      key: IdempotencyKey.of(key),
    });
    return generation.id;
  }

  function finish(generationId: string): void {
    generations.finish(generationId, {
      status: 'OPTIMAL',
      schedule: { assignments: [withCamille], shortfalls: [] },
    });
  }

  const read = () => getCurrentPlanning.execute({ organizationId, siteId, weekStartsOn });

  it('premier calcul en cours : un essai, aucun planning', async () => {
    await launch('first');

    const current = await read();

    expect(current.latestAttempt?.status).toBe('QUEUED');
    expect(current.planning).toBeUndefined();
  });

  it('planning calculé, scénario inchangé', async () => {
    finish(await launch('first'));

    const { planning } = await read();

    expect(planning?.adjusted.schedule.assignments).toEqual([withCamille]);
    expect(planning?.hasScenarioChanged).toBe(false);
  });

  it('les ajustements à la main font partie du planning affiché', async () => {
    const generationId = await launch('first');
    finish(generationId);
    await adjustSchedule.execute({
      organizationId,
      generationId,
      expectedVersion: 0,
      adjustment: { removed: [withCamille], added: [] },
    });

    const { planning } = await read();

    expect(planning?.adjusted.schedule.assignments).toEqual([]);
    expect(planning?.adjusted.adjustments).toHaveLength(1);
  });

  it('signale un scénario modifié, même quand il n’a plus aucun besoin', async () => {
    finish(await launch('first'));

    source.define(organizationId, {
      ...week,
      ruleLimits: { ...week.ruleLimits, maximumDailyMinutes: 540 },
    });
    expect((await read()).planning?.hasScenarioChanged).toBe(true);
    source.define(organizationId, { ...week, shifts: [] });
    expect((await read()).planning?.hasScenarioChanged).toBe(true);
  });

  it('garde le planning précédent pendant un nouveau calcul', async () => {
    const first = await launch('first');
    finish(first);
    clock.advance({ minutes: 5 });
    const second = await launch('second');

    const current = await read();

    expect(current.latestAttempt?.id).toBe(second);
    expect(current.planning?.generation.id).toBe(first);
  });

  it('ne montre rien à une autre organisation', async () => {
    finish(await launch('first'));

    const current = await getCurrentPlanning.execute({
      organizationId: anotherOrganizationId,
      siteId,
      weekStartsOn,
    });

    expect(current).toEqual({ latestAttempt: undefined, planning: undefined });
  });
});
