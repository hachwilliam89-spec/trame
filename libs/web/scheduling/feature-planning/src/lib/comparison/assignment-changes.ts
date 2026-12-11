import type { PlannedShift } from '../planning-facts';
import { positionCoverage, type PositionCoverage } from './coverage-changes';
import type { ComparedShift, GenerationPair } from './generation-pair';

/** Une affectation qui change, telle que le calcul de son côté l'a vue. */
export interface ComparedAssignment {
  key: string;
  /** Jour civil ISO. */
  date: string;
  /** `Lundi 7`. */
  dayLabel: string;
  shiftLabel: string;
  /** `06 h–13 h 20`, à l'heure du site, ce jour-là : un changement d'heure les décale. */
  hours: string;
  positionName: string;
  /** La couverture de ce poste sur ce créneau, avant → après. */
  coverage: PositionCoverage;
}

/** Le même salarié perd une affectation et en gagne une autre. */
export interface MovedAssignment {
  from: ComparedAssignment;
  to: ComparedAssignment;
}

export interface EmployeeAssignmentChanges {
  employeeId: string;
  name: string;
  removed: ComparedAssignment[];
  added: ComparedAssignment[];
  moved: MovedAssignment[];
  unchangedCount: number;
}

export interface AssignmentChanges {
  /** Les salariés dont au moins une affectation change, dans l'ordre de leur premier changement. */
  employees: EmployeeAssignmentChanges[];
  removedCount: number;
  addedCount: number;
  movedCount: number;
  /** Toutes les affectations identiques des deux côtés, salariés sans changement compris. */
  unchangedCount: number;
}

/** Ce qu'un salarié perd et gagne, dans l'ordre des cases de la semaine. */
interface EmployeeTally {
  lost: ComparedAssignment[];
  gained: ComparedAssignment[];
  unchanged: number;
  /** Rang de la première case qui change pour lui. */
  firstChange: number;
}

interface RankedChanges {
  changes: EmployeeAssignmentChanges;
  firstChange: number;
}

/**
 * Les affectations retirées, ajoutées, déplacées et inchangées, par salarié. Une affectation est la
 * même des deux côtés quand le salarié tient le même poste, le même jour, sur le même créneau.
 */
export function assignmentChanges(pair: GenerationPair): AssignmentChanges {
  const tallies = new Map<string, EmployeeTally>();
  pair.shifts.forEach((compared, rank) => {
    recordShift(tallies, compared, rank);
  });
  const ranked: RankedChanges[] = [];
  let unchangedCount = 0;
  for (const [employeeId, tally] of tallies) {
    unchangedCount += tally.unchanged;
    if (tally.lost.length === 0 && tally.gained.length === 0) continue;
    const changes = employeeChanges(employeeId, pair.nameOf(employeeId), tally);
    ranked.push({ changes, firstChange: tally.firstChange });
  }
  const employees = ranked.sort(byFirstChange).map((entry) => entry.changes);
  return {
    employees,
    removedCount: countOf(employees, (employee) => employee.removed.length),
    addedCount: countOf(employees, (employee) => employee.added.length),
    movedCount: countOf(employees, (employee) => employee.moved.length),
    unchangedCount,
  };
}

function recordShift(
  tallies: Map<string, EmployeeTally>,
  compared: ComparedShift,
  rank: number,
): void {
  if (compared.before !== undefined) recordLost(tallies, compared, compared.before, rank);
  if (compared.after !== undefined) recordGained(tallies, compared, compared.after, rank);
}

/** Chaque salarié d'avant garde son affectation, ou la perd. */
function recordLost(
  tallies: Map<string, EmployeeTally>,
  compared: ComparedShift,
  before: PlannedShift,
  rank: number,
): void {
  const afterIds = compared.after?.employeeIds ?? [];
  for (const employeeId of before.employeeIds) {
    const tally = tallyOf(tallies, employeeId);
    if (afterIds.includes(employeeId)) {
      tally.unchanged += 1;
      continue;
    }
    tally.lost.push(comparedAssignment(compared, before));
    tally.firstChange = Math.min(tally.firstChange, rank);
  }
}

/** Un salarié d'après qui n'y était pas gagne cette affectation. */
function recordGained(
  tallies: Map<string, EmployeeTally>,
  compared: ComparedShift,
  after: PlannedShift,
  rank: number,
): void {
  const beforeIds = compared.before?.employeeIds ?? [];
  for (const employeeId of after.employeeIds) {
    if (beforeIds.includes(employeeId)) continue;
    const tally = tallyOf(tallies, employeeId);
    tally.gained.push(comparedAssignment(compared, after));
    tally.firstChange = Math.min(tally.firstChange, rank);
  }
}

function tallyOf(tallies: Map<string, EmployeeTally>, employeeId: string): EmployeeTally {
  const existing = tallies.get(employeeId);
  if (existing !== undefined) return existing;
  const created: EmployeeTally = {
    lost: [],
    gained: [],
    unchanged: 0,
    firstChange: Number.POSITIVE_INFINITY,
  };
  tallies.set(employeeId, created);
  return created;
}

function comparedAssignment(compared: ComparedShift, planned: PlannedShift): ComparedAssignment {
  return {
    key: compared.key,
    date: planned.shift.date,
    dayLabel: `${planned.day.name} ${planned.day.dayOfMonth}`,
    shiftLabel: planned.kind.label,
    hours: planned.hours,
    positionName: planned.positionName,
    coverage: positionCoverage(compared),
  };
}

/** Une affectation perdue et une gagnée par le même salarié, appariées dans l'ordre des jours. */
function employeeChanges(
  employeeId: string,
  name: string,
  tally: EmployeeTally,
): EmployeeAssignmentChanges {
  const moved = pairedInOrder(tally.lost, tally.gained);
  return {
    employeeId,
    name,
    removed: tally.lost.slice(moved.length),
    added: tally.gained.slice(moved.length),
    moved,
    unchangedCount: tally.unchanged,
  };
}

function pairedInOrder(
  lost: readonly ComparedAssignment[],
  gained: readonly ComparedAssignment[],
): MovedAssignment[] {
  const moved: MovedAssignment[] = [];
  const waiting = [...gained];
  for (const from of lost) {
    const to = waiting.shift();
    if (to === undefined) break;
    moved.push({ from, to });
  }
  return moved;
}

function byFirstChange(left: RankedChanges, right: RankedChanges): number {
  if (left.firstChange !== right.firstChange) return left.firstChange - right.firstChange;
  return left.changes.name.localeCompare(right.changes.name, 'fr');
}

function countOf(
  employees: readonly EmployeeAssignmentChanges[],
  count: (employee: EmployeeAssignmentChanges) => number,
): number {
  let sum = 0;
  for (const employee of employees) sum += count(employee);
  return sum;
}
