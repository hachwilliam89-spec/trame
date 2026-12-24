import type { PlannedShift } from '../planning-facts';
import {
  factIndex,
  gainedAssignmentFacts,
  lostAssignmentFacts,
  type FactIndex,
} from './change-facts';
import { pausesChanged } from './changed-slot-hours';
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
  /** `Absent ce jour`, `Besoin passé de 3 à 2` : la liste fermée des faits de #124. */
  facts: string[];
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

export interface UnchangedAssignment {
  key: string;
  name: string;
  label: string;
  hoursChanged: boolean;
}

export interface AssignmentChanges {
  /** Les salariés dont au moins une affectation change, dans l'ordre de leur premier changement. */
  employees: EmployeeAssignmentChanges[];
  removedCount: number;
  addedCount: number;
  movedCount: number;
  /** Toutes les affectations identiques des deux côtés, salariés sans changement compris. */
  unchangedCount: number;
  unchanged: UnchangedAssignment[];
}

/** Ce qu'un salarié perd et gagne, dans l'ordre des cases de la semaine. */
interface EmployeeTally {
  lost: ComparedAssignment[];
  gained: ComparedAssignment[];
  unchanged: number;
  /** Rang de la première case qui change pour lui. */
  firstChange: number;
}

/** Les comptes en cours, et l'index des faits construit une fois. */
interface Tallying {
  tallies: Map<string, EmployeeTally>;
  facts: FactIndex;
  kept: UnchangedAssignment[];
  nameOf: GenerationPair['nameOf'];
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
  const tallying: Tallying = {
    tallies: new Map(),
    facts: factIndex(pair),
    kept: [],
    nameOf: pair.nameOf,
  };
  pair.shifts.forEach((compared, rank) => {
    recordShift(tallying, compared, rank);
  });
  const ranked: RankedChanges[] = [];
  for (const [employeeId, tally] of tallying.tallies) {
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
    unchangedCount: tallying.kept.length,
    unchanged: tallying.kept,
  };
}

function recordShift(tallying: Tallying, compared: ComparedShift, rank: number): void {
  if (compared.before !== undefined) recordLost(tallying, compared, compared.before, rank);
  if (compared.after !== undefined) recordGained(tallying, compared, compared.after, rank);
}

/** Chaque salarié d'avant garde son affectation, ou la perd. */
function recordLost(
  tallying: Tallying,
  compared: ComparedShift,
  before: PlannedShift,
  rank: number,
): void {
  const after = compared.after;
  const hoursChanged =
    after !== undefined &&
    (before.hours !== after.hours ||
      before.shift.effectiveMinutes !== after.shift.effectiveMinutes ||
      pausesChanged(before.shift.breaks, after.shift.breaks));
  for (const employeeId of before.employeeIds) {
    const tally = tallyOf(tallying.tallies, employeeId);
    if (after?.employeeIds.includes(employeeId)) {
      tally.unchanged += 1;
      tallying.kept.push({
        key: `${compared.key}/${employeeId}`,
        name: tallying.nameOf(employeeId),
        label: `${after.day.name} ${after.day.dayOfMonth} · ${after.kind.label} · ${after.positionName}`,
        hoursChanged,
      });
      continue;
    }
    const facts = lostAssignmentFacts(tallying.facts, employeeId, compared);
    tally.lost.push(comparedAssignment(compared, before, facts));
    tally.firstChange = Math.min(tally.firstChange, rank);
  }
}

/** Un salarié d'après qui n'y était pas gagne cette affectation. */
function recordGained(
  tallying: Tallying,
  compared: ComparedShift,
  after: PlannedShift,
  rank: number,
): void {
  const beforeIds = compared.before?.employeeIds ?? [];
  for (const employeeId of after.employeeIds) {
    if (beforeIds.includes(employeeId)) continue;
    const tally = tallyOf(tallying.tallies, employeeId);
    tally.gained.push(comparedAssignment(compared, after, gainedAssignmentFacts(compared)));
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

function comparedAssignment(
  compared: ComparedShift,
  planned: PlannedShift,
  facts: string[],
): ComparedAssignment {
  return {
    key: compared.key,
    date: planned.shift.date,
    dayLabel: `${planned.day.name} ${planned.day.dayOfMonth}`,
    shiftLabel: planned.kind.label,
    hours: planned.hours,
    positionName: planned.positionName,
    coverage: positionCoverage(compared),
    facts,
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
