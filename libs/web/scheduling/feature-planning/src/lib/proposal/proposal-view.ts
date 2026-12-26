import type {
  AdjustmentCheckV1,
  AdjustmentProposalV1,
  ScheduleAdjustmentV1,
  ScheduleAssignmentV1,
} from '@trame/shared/contracts/scheduling';
import { contractRange } from '../absence-view';
import { plannedMinutesOf } from '../adjustment/adjustment-choices';
import { hoursWarning } from '../adjustment/adjustment-text';
import { durationLabel } from '../calendar';
import type { PlannedShift, PlanningFacts } from '../planning-facts';

/** Ce qu'une personne laisse et prend, et ses heures de la semaine. */
export interface ProposalMove {
  employeeId: string;
  name: string;
  /** `Laisse mardi 29 matin · Préparateur de commandes`. */
  lines: string[];
  /** `28 h → 21 h cette semaine · contrat 28–35 h`. */
  hours: string;
}

export interface ProposalView {
  id: string;
  /** `Échanger deux créneaux`. */
  heading: string;
  /** `Échanger deux créneaux : Camille Laurent et Yanis Morel.` */
  sentence: string;
  isOutdated: boolean;
  /** Le moteur n'a pas répondu : sans son verdict, rien ne s'applique. */
  isAwaitingCheck: boolean;
  moves: ProposalMove[];
  /** Les contrats qui passeraient sous leur minimum. */
  warnings: string[];
}

/** Les cases de la grille que le changement toucherait. */
export interface ProposedCells {
  /** `À céder`, `Proposé` ou `À échanger`, par `salarié/jour`. */
  labels: Map<string, string>;
  /** Le premier jour touché : la vue Jour s'y place. */
  firstDate: string | undefined;
}

export function proposalView(proposal: AdjustmentProposalV1, facts: PlanningFacts): ProposalView {
  const { adjustment, check, status } = proposal;
  const heading = headingOf(adjustment);
  const moves = peopleOf(adjustment).map((employeeId) => moveOf(employeeId, adjustment, facts));
  const isOutdated = status === 'OUTDATED';
  return {
    id: proposal.id,
    heading,
    sentence: `${heading} : ${moves.map((move) => move.name).join(' et ')}.`,
    isOutdated,
    isAwaitingCheck: !isOutdated && check === null,
    moves,
    warnings: warningsOf(check, facts),
  };
}

export function proposedCells(
  { removed, added }: ScheduleAdjustmentV1,
  facts: PlanningFacts,
): ProposedCells {
  const labels = new Map<string, string>();
  const dates: string[] = [];
  const mark = ({ shiftId, employeeId }: ScheduleAssignmentV1, label: string) => {
    const planned = plannedShift(shiftId, facts);
    if (planned === undefined) return;
    const cell = `${employeeId}/${planned.day.date}`;
    dates.push(planned.day.date);
    labels.set(cell, labels.has(cell) ? 'À échanger' : label);
  };
  for (const assignment of removed) mark(assignment, 'À céder');
  for (const assignment of added) mark(assignment, 'Proposé');
  return { labels, firstDate: dates.sort().at(0) };
}

function headingOf({ removed, added }: ScheduleAdjustmentV1): string {
  if (removed.length > 1) return 'Échanger deux créneaux';
  const [given] = removed;
  const [taken] = added;
  if (given === undefined) return 'Affecter une place à pourvoir';
  if (taken === undefined) return 'Retirer un créneau';
  return given.employeeId === taken.employeeId ? 'Déplacer une affectation' : 'Donner un créneau';
}

function peopleOf({ removed, added }: ScheduleAdjustmentV1): string[] {
  return [...new Set([...removed, ...added].map((assignment) => assignment.employeeId))];
}

function moveOf(
  employeeId: string,
  { removed, added }: ScheduleAdjustmentV1,
  facts: PlanningFacts,
): ProposalMove {
  const left = shiftsOf(employeeId, removed, facts);
  const taken = shiftsOf(employeeId, added, facts);
  const minutes = plannedMinutesOf(employeeId, facts);
  return {
    employeeId,
    name: facts.nameOf(employeeId),
    lines: [
      ...left.map((planned) => `Laisse ${datedSlot(planned)}`),
      ...taken.map((planned) => `Prend ${datedSlot(planned)}`),
    ],
    hours: hoursText(employeeId, minutes, minutes - minutesOf(left) + minutesOf(taken), facts),
  };
}

function hoursText(
  employeeId: string,
  before: number,
  after: number,
  facts: PlanningFacts,
): string {
  const contract = facts.contractOf(employeeId);
  const range = contract && contractRange(contract.weeklyMinutesMin, contract.weeklyMinutesMax);
  const change =
    before === after
      ? `${durationLabel(before)}, inchangé cette semaine`
      : `${durationLabel(before)} → ${durationLabel(after)} cette semaine`;
  return `${change} · contrat ${range ?? 'inconnu'}`;
}

function warningsOf(check: AdjustmentCheckV1 | null, facts: PlanningFacts): string[] {
  const warnings: string[] = [];
  for (const violation of check?.violations ?? []) {
    const warning = violation.blocking ? undefined : hoursWarning(violation, facts);
    if (warning !== undefined) warnings.push(warning);
  }
  return warnings;
}

function shiftsOf(
  employeeId: string,
  assignments: readonly ScheduleAssignmentV1[],
  facts: PlanningFacts,
): PlannedShift[] {
  const held = assignments.filter((assignment) => assignment.employeeId === employeeId);
  return held.flatMap(({ shiftId }) => plannedShift(shiftId, facts) ?? []);
}

function plannedShift(shiftId: string, facts: PlanningFacts): PlannedShift | undefined {
  return facts.shifts.find(({ shift }) => shift.id === shiftId);
}

function minutesOf(shifts: readonly PlannedShift[]): number {
  let minutes = 0;
  for (const { shift } of shifts) minutes += shift.effectiveMinutes;
  return minutes;
}

/** `mardi 29 matin · Préparateur de commandes`. */
function datedSlot({ day, kind, positionName }: PlannedShift): string {
  const slot = `${day.name} ${day.dayOfMonth} ${kind.label}`.toLocaleLowerCase('fr');
  return `${slot} · ${positionName}`;
}

/** `Claude propose 2 changements`. */
export function proposalCountLabel(count: number): string {
  return count > 1 ? `Claude propose ${count} changements` : 'Claude propose un changement';
}
