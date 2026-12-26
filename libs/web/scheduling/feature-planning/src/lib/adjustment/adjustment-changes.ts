import type {
  ScheduleAssignmentV1,
  ScheduleDraftV1,
  ScheduleGenerationV1,
} from '@trame/shared/contracts/scheduling';
import type { GridChanges } from '../planning-versions';

/** Les cases que les ajustements ont changées par rapport au planning calculé (US-072). */
export function adjustmentChanges(
  generation: ScheduleGenerationV1,
  draft: ScheduleDraftV1,
): GridChanges {
  const calculated = generation.outcome?.result.schedule?.assignments ?? [];
  const adjusted = draft.schedule.assignments;
  const dates = new Map(generation.problem.shifts.map((shift) => [shift.id, shift.date]));
  const cells = new Map<string, string[]>();
  const mark = (assignment: ScheduleAssignmentV1, label: string) => {
    const cell = `${assignment.employeeId}/${dates.get(assignment.shiftId) ?? ''}`;
    cells.set(cell, [...(cells.get(cell) ?? []), label]);
  };
  for (const removed of missingFrom(adjusted, calculated)) mark(removed, 'Retiré');
  for (const added of missingFrom(calculated, adjusted)) mark(added, 'Ajouté');
  // Chaque case porte sa marque : les compteurs par jour et par salarié restent à la comparaison.
  return { time: '', cells, employees: new Map(), days: new Map(), positions: new Set() };
}

/** Les affectations de `candidates` que `schedule` n'a pas. */
function missingFrom(
  schedule: readonly ScheduleAssignmentV1[],
  candidates: readonly ScheduleAssignmentV1[],
): ScheduleAssignmentV1[] {
  const known = new Set(schedule.map(assignmentKey));
  return candidates.filter((candidate) => !known.has(assignmentKey(candidate)));
}

function assignmentKey(assignment: ScheduleAssignmentV1): string {
  return `${assignment.shiftId}/${assignment.employeeId}`;
}
