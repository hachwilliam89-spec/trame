import type {
  AdjustmentCheckV1,
  AdjustmentViolationV1,
  ScheduleAdjustmentV1,
  ScheduleDraftV1,
  ScheduleGenerationV1,
} from '@trame/shared/contracts/scheduling';
import {
  dateOf,
  personId,
  positionId,
  templateId,
  type Person,
  type Position,
  type Slot,
} from '../comparison/demo-week.fixture';

/*
 * Ajustements à la main de la semaine 50 de démonstration (US-072). Les verdicts sont écrits à la
 * main : ces tests vérifient ce que l'écran en dit, le moteur a ses propres tests.
 */

/** L'identifiant du créneau d'un jour (0 pour le lundi), dans cette génération. */
export function shiftIdOf(
  generation: ScheduleGenerationV1,
  day: number,
  slot: Slot,
  position: Position,
): string {
  const found = generation.problem.shifts.find(
    (shift) =>
      shift.date === dateOf(day) &&
      shift.shiftTemplateId === templateId(slot) &&
      shift.positionId === positionId(position),
  );
  if (found === undefined) throw new Error('Créneau absent de la semaine de démonstration');
  return found.id;
}

export function assignmentOf(shiftId: string, person: Person) {
  return { shiftId, employeeId: personId(person) };
}

export function violation(
  ruleId: AdjustmentViolationV1['ruleId'],
  person: Person,
  shiftIds: string[],
  facts: Partial<AdjustmentViolationV1> = {},
): AdjustmentViolationV1 {
  return {
    ruleId,
    employeeId: personId(person),
    shiftIds,
    blocking: true,
    measure: null,
    missingSkills: [],
    ...facts,
  };
}

/** Des heures sous le minimum du contrat : tolérées, « à compléter ». */
export function hoursToComplete(
  person: Person,
  measuredMinutes: number,
  limitMinutes: number,
): AdjustmentViolationV1 {
  const measure = { measuredMinutes, limitMinutes };
  return violation('VOLUME_CONTRACTUEL', person, [], { blocking: false, measure });
}

export function checkOf(...violations: AdjustmentViolationV1[]): AdjustmentCheckV1 {
  return {
    verdict: violations.length === 0 ? 'FEASIBLE' : 'INFEASIBLE',
    accepted: violations.every((found) => !found.blocking),
    violations,
    coverage: [],
  };
}

/** Le brouillon que l'API rend après ces ajustements. */
export function draftOf(
  generation: ScheduleGenerationV1,
  adjustments: ScheduleAdjustmentV1[],
  violations: AdjustmentViolationV1[] = [],
): ScheduleDraftV1 {
  let assignments = generation.outcome?.result.schedule?.assignments ?? [];
  for (const { removed, added } of adjustments) {
    const isRemoved = (shiftId: string, employeeId: string) =>
      removed.some((gone) => gone.shiftId === shiftId && gone.employeeId === employeeId);
    const kept = assignments.filter(({ shiftId, employeeId }) => !isRemoved(shiftId, employeeId));
    assignments = [...kept, ...added];
  }
  return {
    generationId: generation.id,
    version: adjustments.length,
    schedule: { assignments, shortfalls: [] },
    adjustments,
    violations,
    canUndo: adjustments.length > 0,
    canRedo: false,
    updatedAt: null,
  };
}
