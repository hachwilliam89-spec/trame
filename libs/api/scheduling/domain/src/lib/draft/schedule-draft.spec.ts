import type { AdjustmentViolationV1, SchedulingProblemV1 } from '@trame/shared/contracts';
import type { ScheduleGeneration } from '../generation/schedule-generation';
import {
  abandonAdjustments,
  draftSchedule,
  draftViolations,
  hasAdjustments,
  MAX_DRAFT_ADJUSTMENTS,
  NoAdjustmentToRedoError,
  NoAdjustmentToUndoError,
  openDraft,
  recordAdjustment,
  redoAdjustment,
  type ScheduleDraft,
  TooManyAdjustmentsError,
  undoAdjustment,
} from './schedule-draft';

const CAMILLE = '0190f0a0-0000-7000-8000-000000000041';
const YANIS = '0190f0a0-0000-7000-8000-000000000042';
const INES = '0190f0a0-0000-7000-8000-000000000043';
const MONDAY = 'lundi-matin';
const TUESDAY = 'mardi-matin';
const now = Temporal.Instant.from('2026-11-17T10:00:00Z');
const later = Temporal.Instant.from('2026-11-17T10:05:00Z');

const generation: ScheduleGeneration = {
  id: '0190f0a0-0000-7000-8000-0000000000e1',
  organizationId: '0190f0a0-0000-7000-8000-00000000000a',
  siteId: '0190f0a0-0000-7000-8000-0000000000d1',
  weekStartsOn: Temporal.PlainDate.from('2026-11-23'),
  status: 'SUCCEEDED',
  problem: {
    weekStartsOn: '2026-11-23',
    timeZone: 'Europe/Paris',
    shifts: [shift(MONDAY, 1), shift(TUESDAY, 2)],
    employees: [],
    rules: [{ id: 'UN_SEUL_SHIFT' }],
    objective: { mode: 'STANDARD' },
  },
  parameters: { timeLimitSeconds: 30, workers: 1, seed: 0 },
  excludedEmployees: [],
  absenceValuations: [],
  warnings: [],
  createdAt: now,
  outcome: {
    result: {
      status: 'OPTIMAL',
      schedule: {
        assignments: [assign(MONDAY, CAMILLE), assign(TUESDAY, YANIS)],
        shortfalls: [{ shiftId: TUESDAY, requiredCount: 2, assignedCount: 1 }],
      },
    },
    checkedRules: ['UN_SEUL_SHIFT'],
    solveSeconds: 0.1,
  },
};

function shift(id: string, requiredCount: number): SchedulingProblemV1['shifts'][number] {
  return {
    id,
    date: '2026-11-23',
    shiftTemplateId: '0190f0a0-0000-7000-8000-000000000011',
    positionId: '0190f0a0-0000-7000-8000-000000000021',
    startsAt: '2026-11-23T06:00:00+01:00',
    endsAt: '2026-11-23T13:20:00+01:00',
    effectiveMinutes: 420,
    requiredSkillIds: [],
    requiredCount,
    breaks: [],
  };
}

function assign(shiftId: string, employeeId: string) {
  return { shiftId, employeeId };
}

function hoursToComplete(employeeId: string): AdjustmentViolationV1 {
  return {
    ruleId: 'VOLUME_CONTRACTUEL',
    employeeId,
    shiftIds: [],
    blocking: false,
    measure: { measuredMinutes: 1260, limitMinutes: 1680 },
    missingSkills: [],
  };
}

const giveMondayToInes = {
  removed: [assign(MONDAY, CAMILLE)],
  added: [assign(MONDAY, INES)],
};
const removeYanisFromTuesday = { removed: [assign(TUESDAY, YANIS)], added: [] };
const giveTuesdayToCamille = { removed: [], added: [assign(TUESDAY, CAMILLE)] };

function adjustedTwice(): ScheduleDraft {
  const once = recordAdjustment(openDraft(generation), giveMondayToInes, [], now);
  return recordAdjustment(once, removeYanisFromTuesday, [], later);
}

describe('Brouillon d’un planning (US-073)', () => {
  it('s’ouvre sur le planning calculé, sans ajustement', () => {
    const draft = openDraft(generation);

    expect(draft.version).toBe(0);
    expect(draft.updatedAt).toBeUndefined();
    expect(hasAdjustments(draft)).toBe(false);
    expect(draftSchedule(generation, draft)).toEqual(generation.outcome?.result.schedule);
  });

  it('BDD Donner un créneau : applique l’ajustement et passe à la version suivante', () => {
    const draft = recordAdjustment(openDraft(generation), giveMondayToInes, [], now);

    expect(draft.version).toBe(1);
    expect(draft.updatedAt).toEqual(now);
    expect(draftSchedule(generation, draft).assignments).toEqual([
      assign(TUESDAY, YANIS),
      assign(MONDAY, INES),
    ]);
  });

  it('BDD Retirer une personne : la place devient à pourvoir', () => {
    const { shortfalls } = draftSchedule(generation, adjustedTwice());

    expect(shortfalls).toEqual([{ shiftId: TUESDAY, requiredCount: 2, assignedCount: 0 }]);
  });

  it('BDD Annuler et rétablir : du plus récent au plus ancien, un ajustement à la fois', () => {
    const adjusted = adjustedTwice();

    const undone = undoAdjustment(adjusted, later);
    expect(undone.version).toBe(3);
    expect(draftSchedule(generation, undone).assignments).toEqual([
      assign(TUESDAY, YANIS),
      assign(MONDAY, INES),
    ]);

    const redone = redoAdjustment(undone, later);
    expect(redone.version).toBe(4);
    expect(draftSchedule(generation, redone)).toEqual(draftSchedule(generation, adjusted));
  });

  it('un nouvel ajustement remplace ceux qui étaient annulés', () => {
    const undone = undoAdjustment(adjustedTwice(), later);

    const draft = recordAdjustment(undone, giveTuesdayToCamille, [], later);

    expect(() => redoAdjustment(draft, later)).toThrow(NoAdjustmentToRedoError);
    expect(draftSchedule(generation, draft).assignments).toEqual([
      assign(TUESDAY, YANIS),
      assign(MONDAY, INES),
      assign(TUESDAY, CAMILLE),
    ]);
  });

  it('refuse d’annuler ou de rétablir quand il n’y a rien à défaire ou à refaire', () => {
    const draft = openDraft(generation);

    expect(() => undoAdjustment(draft, now)).toThrow(NoAdjustmentToUndoError);
    expect(() => redoAdjustment(draft, now)).toThrow(NoAdjustmentToRedoError);
  });

  it('BDD Revenir au planning calculé : abandonne tout, sans revenir à une ancienne version', () => {
    const abandoned = abandonAdjustments(adjustedTwice(), later);

    expect(abandoned.version).toBe(3);
    expect(hasAdjustments(abandoned)).toBe(false);
    expect(() => redoAdjustment(abandoned, later)).toThrow(NoAdjustmentToRedoError);
    expect(draftSchedule(generation, abandoned)).toEqual(generation.outcome?.result.schedule);
  });

  it('abandonner un brouillon sans ajustement ne change rien', () => {
    const draft = openDraft(generation);

    expect(abandonAdjustments(draft, now)).toBe(draft);
  });

  it('BDD Sous le minimum du contrat : garde les heures à compléter jusqu’à ce qu’elles le soient', () => {
    const removed = recordAdjustment(
      openDraft(generation),
      removeYanisFromTuesday,
      [hoursToComplete(YANIS)],
      now,
    );
    const otherPeople = recordAdjustment(
      removed,
      giveMondayToInes,
      [hoursToComplete(CAMILLE)],
      now,
    );
    expect(draftViolations(otherPeople)).toEqual([
      hoursToComplete(YANIS),
      hoursToComplete(CAMILLE),
    ]);

    const completed = recordAdjustment(
      otherPeople,
      { removed: [], added: [assign(TUESDAY, YANIS)] },
      [],
      later,
    );
    expect(draftViolations(completed)).toEqual([hoursToComplete(CAMILLE)]);

    expect(draftViolations(undoAdjustment(completed, later))).toEqual([
      hoursToComplete(YANIS),
      hoursToComplete(CAMILLE),
    ]);
  });

  it('borne le nombre d’ajustements d’un brouillon', () => {
    const adjustment = { adjustment: giveMondayToInes, violations: [] };
    const full: ScheduleDraft = {
      ...openDraft(generation),
      version: MAX_DRAFT_ADJUSTMENTS,
      adjustments: Array(MAX_DRAFT_ADJUSTMENTS).fill(adjustment),
      appliedCount: MAX_DRAFT_ADJUSTMENTS,
    };

    expect(() => recordAdjustment(full, giveTuesdayToCamille, [], now)).toThrow(
      TooManyAdjustmentsError,
    );
  });
});
