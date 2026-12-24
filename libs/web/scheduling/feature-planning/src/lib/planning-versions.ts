import type { ScheduleGenerationV1 } from '@trame/shared/contracts/scheduling';
import type { PlanningCatalog } from '@trame/web/scheduling/data-access';
import { absencesOn } from './absence-view';
import { durationLabel } from './calendar';
import { calculationTimeLabel } from './comparison/calculation-proof';
import { assignmentHoursChanged } from './comparison/changed-slot-hours';
import { generationPair, type ComparedShift } from './comparison/generation-pair';
import { solveDurationLabel, type WeekSummary } from './week-summary';

export interface GridChanges {
  time: string;
  cells: Map<string, string[]>;
  employees: Map<string, number>;
  days: Map<string, number>;
  positions: Set<string>;
}

export function versionLabel(generation: ScheduleGenerationV1): string | undefined {
  const outcome = generation.outcome;
  if (!outcome) return undefined;
  const verdict =
    outcome.result.status === 'OPTIMAL'
      ? 'meilleur résultat possible'
      : 'planning trouvé, un meilleur peut exister';
  return `Calcul de ${calculationTimeLabel(generation)} · ${verdict} · ${solveDurationLabel(outcome.solveSeconds)}`;
}

/** Même index des deux côtés, y compris quand une case n’a plus aucun besoin. */
export function gridChanges(
  before: ScheduleGenerationV1,
  after: ScheduleGenerationV1,
  catalog: PlanningCatalog,
): GridChanges {
  const changes: GridChanges = {
    time: calculationTimeLabel(after),
    cells: new Map(),
    employees: new Map(),
    days: new Map(),
    positions: new Set(),
  };
  const pair = generationPair(before, after, catalog);
  for (const shift of pair.shifts) {
    markShift(changes, shift);
  }
  const previous = new Map(before.problem.employees.map((employee) => [employee.id, employee]));
  for (const employee of after.problem.employees) {
    const original = previous.get(employee.id);
    if (!original) continue;
    for (const { date } of pair.after.facts.days) {
      const was = absencesOn(original.unavailabilities, date, before.problem.timeZone);
      const now = absencesOn(employee.unavailabilities, date, after.problem.timeZone);
      markAbsence(changes, employee.id, date, was, now);
    }
  }
  return changes;
}

function markAbsence(
  changes: GridChanges,
  employee: string,
  date: string,
  was: string[],
  now: string[],
): void {
  const key = `${employee}/${date}`;
  if (changes.cells.has(key) || was.sort().join('|') === now.sort().join('|')) return;
  let label = 'Absence modifiée';
  if (!was.length) label = 'Absence ajoutée';
  if (!now.length) label = 'Absence retirée';
  changes.cells.set(key, [label]);
  changes.employees.set(employee, (changes.employees.get(employee) ?? 0) + 1);
  changes.days.set(date, (changes.days.get(date) ?? 0) + 1);
}

export function weekDeltas(before: WeekSummary, after: WeekSummary) {
  const minutes = after.plannedMinutes - before.plannedMinutes;
  return {
    degraded: after.missingPlaces > before.missingPlaces,
    assigned: signed(after.assignedPlaces - before.assignedPlaces),
    missing: signed(after.missingPlaces - before.missingPlaces),
    hours: signed(minutes, durationLabel(Math.abs(minutes))),
  };
}

function signed(value: number, label = String(Math.abs(value))): string | undefined {
  if (value === 0) return undefined;
  return (value > 0 ? '+' : '−') + label;
}

function markShift(changes: GridChanges, shift: ComparedShift): void {
  const { before, after, named } = shift;
  const hoursChanged = assignmentHoursChanged(shift);
  const count = markAssignments(changes, shift, hoursChanged);
  if (count === 0 && !hoursChanged && before?.shift.requiredCount === after?.shift.requiredCount)
    return;
  changes.positions.add(shift.key);
  const date = named.shift.date;
  // Un besoin modifié sans mouvement reste visible dans la vue Jour.
  changes.days.set(date, (changes.days.get(date) ?? 0) + Math.max(1, count));
}

function markAssignments(
  changes: GridChanges,
  shift: ComparedShift,
  hoursChanged: boolean,
): number {
  const { before, after, named } = shift;
  const previous = new Set(before?.employeeIds);
  const current = new Set(after?.employeeIds);
  let count = 0;
  for (const employee of new Set([...previous, ...current])) {
    const label = changeLabel(previous.has(employee), current.has(employee), hoursChanged);
    if (label === undefined) continue;
    const key = `${employee}/${named.shift.date}`;
    const labels = changes.cells.get(key) ?? [];
    labels.push(`${named.positionName} · ${named.kind.label} · ${label}`);
    changes.cells.set(key, labels);
    changes.employees.set(employee, (changes.employees.get(employee) ?? 0) + 1);
    count++;
  }
  return count;
}

function changeLabel(before: boolean, after: boolean, hoursChanged: boolean): string | undefined {
  if (!before) return 'Ajoutée';
  if (!after) return 'Retirée';
  return hoursChanged ? 'Horaires changés' : undefined;
}
