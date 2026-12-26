import type { WeekPlanning } from '@trame/api/scheduling/domain';
import { FixedClock } from '@trame/platform/clock';
import { IdempotencyKey } from '@trame/platform/idempotency';
import { SequentialIdGenerator } from '@trame/platform/ids';
import type { AdjustmentViolationV1, ScheduleAdjustmentV1 } from '@trame/shared/contracts';
import {
  InMemoryAdjustmentChecker,
  InMemoryScheduleDrafts,
  InMemoryScheduleGenerations,
  InMemoryWeekPlanningSource,
} from '../../testing';
import {
  AdjustmentCheckUnavailableError,
  NoScheduleToAdjustError,
} from '../adjustment/adjustment.errors';
import { CheckAdjustments } from '../adjustment/check-adjustments';
import { ScheduleGenerationNotFoundError } from '../generation/generation.errors';
import { StartScheduleGeneration } from '../generation/start-schedule-generation';
import { AdjustSchedule } from './adjust-schedule';
import {
  AdjustmentRefusedError,
  AdjustmentsWouldBeLostError,
  ScenarioChangedError,
  ScheduleDraftChangedError,
  ScheduleSupersededError,
} from './draft.errors';
import { GetScheduleDraft } from './get-schedule-draft';
import { RecalculateSchedule } from './recalculate-schedule';
import { ReviseScheduleDraft } from './revise-schedule-draft';

const organizationId = '0190f0a0-0000-7000-8000-00000000000a';
const anotherOrganizationId = '0190f0a0-0000-7000-8000-00000000000b';
const SITE_ID = '0190f0a0-0000-7000-8000-0000000000d1';
const CAMILLE = '0190f0a0-0000-7000-8000-000000000041';
const INES = '0190f0a0-0000-7000-8000-000000000043';
const MONDAY = Temporal.PlainDate.from('2026-11-23');
const MONDAY_MORNING =
  '2026-11-23/0190f0a0-0000-7000-8000-000000000011/0190f0a0-0000-7000-8000-000000000021';

const withCamille = { shiftId: MONDAY_MORNING, employeeId: CAMILLE };
const withInes = { shiftId: MONDAY_MORNING, employeeId: INES };
const giveToInes: ScheduleAdjustmentV1 = { removed: [withCamille], added: [withInes] };
const removeInes: ScheduleAdjustmentV1 = { removed: [withInes], added: [] };

const shortRest: AdjustmentViolationV1 = {
  ruleId: 'REPOS_QUOTIDIEN_MIN',
  employeeId: INES,
  shiftIds: [MONDAY_MORNING],
  blocking: true,
  measure: { measuredMinutes: 550, limitMinutes: 660 },
  missingSkills: [],
};
const hoursToComplete: AdjustmentViolationV1 = {
  ruleId: 'VOLUME_CONTRACTUEL',
  employeeId: CAMILLE,
  shiftIds: [],
  blocking: false,
  measure: { measuredMinutes: 1260, limitMinutes: 1680 },
  missingSkills: [],
};

const planning: WeekPlanning = {
  siteId: SITE_ID,
  weekStartsOn: MONDAY,
  timeZone: 'Europe/Paris',
  shifts: [
    {
      date: MONDAY,
      shiftTemplateId: '0190f0a0-0000-7000-8000-000000000011',
      positionId: '0190f0a0-0000-7000-8000-000000000021',
      startsAt: Temporal.Instant.from('2026-11-23T05:00:00Z'),
      endsAt: Temporal.Instant.from('2026-11-23T12:20:00Z'),
      effectiveMinutes: 420,
      breaks: [],
      requiredSkillIds: [],
      requiredCount: 1,
    },
  ],
  employees: [employee(CAMILLE), employee(INES)],
  absences: [],
  absenceValuations: [],
  employeesWithAbsenceToDefine: [],
  ruleLimits: {
    minimumDailyRestMinutes: 660,
    maximumDailyMinutes: 600,
    maximumWeeklyMinutes: 2880,
  },
};

function employee(id: string): WeekPlanning['employees'][number] {
  const startsOn = Temporal.PlainDate.from('2026-01-05');
  return {
    id,
    qualifications: [],
    contracts: [{ weeklyMinutesMin: 0, weeklyMinutesMax: 2100, startsOn, endsOn: undefined }],
  };
}

describe('Brouillon d’un planning ajusté à la main (US-073)', () => {
  let generations: InMemoryScheduleGenerations;
  let source: InMemoryWeekPlanningSource;
  let checker: InMemoryAdjustmentChecker;
  let checkAdjustments: CheckAdjustments;
  let getDraft: GetScheduleDraft;
  let adjustSchedule: AdjustSchedule;
  let reviseDraft: ReviseScheduleDraft;
  let recalculate: RecalculateSchedule;
  let clock: FixedClock;
  let generationId: string;

  beforeEach(async () => {
    clock = new FixedClock('2026-11-17T10:00:00Z');
    const drafts = new InMemoryScheduleDrafts();
    generations = new InMemoryScheduleGenerations();
    source = new InMemoryWeekPlanningSource();
    source.define(organizationId, planning);
    checker = new InMemoryAdjustmentChecker();
    const start = new StartScheduleGeneration(
      generations,
      source,
      clock,
      new SequentialIdGenerator(),
    );
    checkAdjustments = new CheckAdjustments(generations, drafts, checker);
    getDraft = new GetScheduleDraft(generations, drafts);
    adjustSchedule = new AdjustSchedule(generations, drafts, source, checker, clock);
    reviseDraft = new ReviseScheduleDraft(generations, drafts, clock);
    recalculate = new RecalculateSchedule(start, generations, drafts);
    generationId = (await launch('first')).id;
    finish(generationId);
  });

  function launch(key: string, abandonAdjustments = false) {
    return recalculate.execute({
      organizationId,
      siteId: SITE_ID,
      weekStartsOn: MONDAY,
      key: IdempotencyKey.of(key),
      abandonAdjustments,
    });
  }
  function finish(id: string): void {
    generations.finish(id, {
      status: 'OPTIMAL',
      schedule: { assignments: [withCamille], shortfalls: [] },
    });
  }
  function read(owner = organizationId) {
    return getDraft.execute({ organizationId: owner, generationId });
  }
  function adjust(
    expectedVersion: number,
    adjustment = giveToInes,
    target: { organizationId: string; generationId: string } = { organizationId, generationId },
  ) {
    return adjustSchedule.execute({ ...target, expectedVersion, adjustment });
  }
  function revise(
    revision: 'UNDO' | 'REDO' | 'ABANDON',
    expectedVersion: number,
    owner = organizationId,
  ) {
    return reviseDraft.execute({ organizationId: owner, generationId, expectedVersion, revision });
  }

  it('BDD Une génération ouvre un brouillon : le planning calculé, à la version 0', async () => {
    const draft = await read();

    expect(draft.version).toBe(0);
    expect(draft.schedule.assignments).toEqual([withCamille]);
    expect(draft).toMatchObject({
      adjustments: [],
      violations: [],
      canUndo: false,
      canRedo: false,
    });
  });

  it('BDD Retrouver ses ajustements : enregistrés, avec les heures à compléter', async () => {
    checker.answerWith({ verdict: 'INFEASIBLE', violations: [hoursToComplete] });

    const saved = await adjust(0);

    expect(saved.version).toBe(1);
    expect(saved.schedule.assignments).toEqual([withInes]);
    expect(saved.violations).toEqual([hoursToComplete]);
    expect(saved).toMatchObject({ adjustments: [giveToInes], canUndo: true, canRedo: false });
    expect(await read()).toEqual(saved);
  });

  it('fait juger chaque ajustement sur le planning déjà ajusté', async () => {
    await adjust(0);
    await adjust(1, removeInes);
    await checkAdjustments.execute({ organizationId, generationId, adjustments: [giveToInes] });

    expect(checker.requests.map((request) => request.assignments)).toEqual([
      [withCamille],
      [withInes],
      [],
    ]);
  });

  it('BDD Ajustement refusé : rend les faits, et n’enregistre rien', async () => {
    checker.answerWith({ verdict: 'INFEASIBLE', accepted: false, violations: [shortRest] });

    const refusal = await adjust(0).catch((error: unknown) => error);

    expect(refusal).toBeInstanceOf(AdjustmentRefusedError);
    expect((refusal as AdjustmentRefusedError).check.violations).toEqual([shortRest]);
    expect((await read()).version).toBe(0);
  });

  it('BDD Moteur indisponible : n’enregistre rien', async () => {
    checker.failWith(new AdjustmentCheckUnavailableError());

    await expect(adjust(0)).rejects.toThrow(AdjustmentCheckUnavailableError);
    expect((await read()).version).toBe(0);
  });

  it('BDD Planning modifié ailleurs : refuse la version dépassée et garde le premier ajustement', async () => {
    await adjust(0);

    const conflict = await adjust(0, removeInes).catch((error: unknown) => error);

    expect(conflict).toBeInstanceOf(ScheduleDraftChangedError);
    expect((conflict as ScheduleDraftChangedError).currentVersion).toBe(1);
    expect((await read()).schedule.assignments).toEqual([withInes]);
    expect(checker.requests).toHaveLength(1);
  });

  it('de deux ajustements simultanés sur la même version, un seul passe', async () => {
    const outcomes = await Promise.allSettled([adjust(0), adjust(0)]);

    expect(outcomes.map((outcome) => outcome.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect((await read()).version).toBe(1);
  });

  it('BDD Annuler, rétablir, puis revenir au planning calculé, même sans le moteur', async () => {
    await adjust(0);
    checker.failWith(new AdjustmentCheckUnavailableError());

    const undone = await revise('UNDO', 1);
    expect(undone.schedule.assignments).toEqual([withCamille]);
    expect(undone).toMatchObject({
      version: 2,
      adjustments: [],
      canUndo: false,
      canRedo: true,
    });

    const redone = await revise('REDO', 2);
    expect(redone.schedule.assignments).toEqual([withInes]);

    const abandoned = await revise('ABANDON', 3);
    expect(abandoned.schedule.assignments).toEqual([withCamille]);
    expect(abandoned).toMatchObject({ version: 4, canUndo: false, canRedo: false });
    expect(await read()).toEqual(abandoned);
  });

  it('revenir au planning calculé sans ajustement ne crée pas de version', async () => {
    expect((await revise('ABANDON', 0)).version).toBe(0);
  });

  it('refuse d’annuler sur une version dépassée', async () => {
    await adjust(0);

    await expect(revise('UNDO', 0)).rejects.toThrow(ScheduleDraftChangedError);
  });

  it('BDD Scénario modifié depuis le calcul : demande de relancer le calcul', async () => {
    const absence = {
      employeeId: INES,
      startsAt: Temporal.Instant.from('2026-11-22T23:00:00Z'),
      endsAt: Temporal.Instant.from('2026-11-23T23:00:00Z'),
    };
    source.define(organizationId, { ...planning, absences: [absence] });
    await expect(adjust(0)).rejects.toThrow(ScenarioChangedError);

    source.define(organizationId, { ...planning, shifts: [] });
    await expect(adjust(0)).rejects.toThrow(ScenarioChangedError);
    expect(checker.requests).toEqual([]);
  });

  it('refuse d’ajuster un planning qu’un nouveau calcul remplace', async () => {
    clock.set('2026-11-17T10:01:00Z');
    const second = await launch('second');
    await expect(adjust(0)).rejects.toThrow(ScheduleSupersededError);

    finish(second.id);
    await expect(adjust(0)).rejects.toThrow(ScheduleSupersededError);
    await expect(
      adjust(0, giveToInes, { organizationId, generationId: second.id }),
    ).resolves.toMatchObject({ version: 1 });
  });

  it('BDD Relancer le calcul : demande de confirmer l’abandon des ajustements', async () => {
    await adjust(0);

    await expect(launch('second')).rejects.toThrow(AdjustmentsWouldBeLostError);
    expect(generations.messages()).toHaveLength(1);

    const confirmed = await launch('second', true);
    expect(confirmed.status).toBe('QUEUED');
    // La même demande rejouée après une coupure ne redemande rien.
    expect((await launch('second')).id).toBe(confirmed.id);
  });

  it('relance sans confirmation quand tous les ajustements sont annulés', async () => {
    await adjust(0);
    await revise('UNDO', 1);

    await expect(launch('second')).resolves.toMatchObject({ status: 'QUEUED' });
  });

  it('Isolation : le brouillon d’une autre organisation est introuvable', async () => {
    const elsewhere = { organizationId: anotherOrganizationId, generationId };

    await expect(read(anotherOrganizationId)).rejects.toThrow(ScheduleGenerationNotFoundError);
    await expect(adjust(0, giveToInes, elsewhere)).rejects.toThrow(ScheduleGenerationNotFoundError);
    await expect(revise('ABANDON', 0, anotherOrganizationId)).rejects.toThrow(
      ScheduleGenerationNotFoundError,
    );
    expect(checker.requests).toEqual([]);
  });

  it('n’ouvre pas de brouillon sans planning', async () => {
    clock.set('2026-11-17T10:01:00Z');
    generationId = (await launch('second')).id;

    await expect(read()).rejects.toThrow(NoScheduleToAdjustError);
    await expect(adjust(0)).rejects.toThrow(NoScheduleToAdjustError);
  });
});
