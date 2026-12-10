import type { SchedulingProblemV1 } from '@trame/shared/contracts';
import { hasSchedule, isSameWeek, type ScheduleGeneration } from './schedule-generation';

type ReferenceAssignment = Extract<
  SchedulingProblemV1['objective'],
  { mode: 'STABLE' }
>['referenceAssignments'][number];

/** La génération de référence porte sur un autre site, une autre semaine, ou n'a pas de planning. */
export class UnusableReferenceGenerationError extends Error {
  constructor() {
    super(
      'La génération de référence doit porter sur le même site et la même semaine, avec un planning.',
    );
  }
}

/**
 * Objectif stable (US-065) : le moteur garde le plus d'affectations du planning de référence, sans
 * perdre aucune place pourvue. Les affectations sont triées : une même référence donne toujours
 * le même problème.
 */
export function stableObjectiveFrom(
  reference: ScheduleGeneration,
  siteId: string,
  weekStartsOn: Temporal.PlainDate,
): SchedulingProblemV1['objective'] {
  if (!isSameWeek(reference, siteId, weekStartsOn) || !hasSchedule(reference)) {
    throw new UnusableReferenceGenerationError();
  }
  const assignments = reference.outcome?.result.schedule?.assignments ?? [];
  const referenceAssignments = assignments.map((assignment): ReferenceAssignment => ({
    shiftId: assignment.shiftId,
    employeeId: assignment.employeeId,
  }));
  referenceAssignments.sort(byShiftThenEmployee);
  return { mode: 'STABLE', referenceAssignments };
}

function byShiftThenEmployee(left: ReferenceAssignment, right: ReferenceAssignment): number {
  if (left.shiftId !== right.shiftId) {
    return left.shiftId < right.shiftId ? -1 : 1;
  }
  if (left.employeeId === right.employeeId) {
    return 0;
  }
  return left.employeeId < right.employeeId ? -1 : 1;
}
