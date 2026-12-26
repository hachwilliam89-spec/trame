import type { AdjustmentCheckV1, ScheduleAdjustmentV1 } from '@trame/shared/contracts/scheduling';
import { durationLabel } from '../calendar';
import type { PlannedShift, PlanningFacts } from '../planning-facts';
import { blockingViolations, refusalReason } from './adjustment-text';
import { missingPeople, slotName, slotTitle } from './open-places';

/** Donner, échanger ou déplacer une affectation ; affecter une place à pourvoir. */
export type AdjustmentKind = 'give' | 'swap' | 'move' | 'fill';

/** Ce que le manager a choisi dans la grille. Sans salarié : une place à pourvoir. */
export interface AdjustmentTarget {
  shiftId: string;
  employeeId: string | undefined;
}

/** Un ajustement à faire juger par le moteur, et ce que sa ligne affiche. */
export interface AdjustmentChoice {
  adjustment: ScheduleAdjustmentV1;
  name: string;
  /** `14 h → 21 h`, `Contre mardi matin · Cariste`. */
  detail: string;
}

export interface RefusedChoice {
  name: string;
  reason: string;
}

export interface ChoiceView {
  possible: AdjustmentChoice[];
  refused: RefusedChoice[];
  refusedCount: number;
}

/** À partir de ce nombre, les personnes sans l'habilitation tiennent sur une seule ligne. */
const GROUPED_FROM = 3;

/**
 * Tous les ajustements du même type, sans en juger aucun : seul le moteur connaît les règles. Ne
 * sont écartés que ceux qui n'ont pas de sens, comme donner un créneau à qui le tient déjà.
 */
export function possibleAdjustments(
  kind: AdjustmentKind,
  target: AdjustmentTarget,
  facts: PlanningFacts,
): AdjustmentChoice[] {
  const planned = facts.shifts.find((candidate) => candidate.shift.id === target.shiftId);
  if (planned === undefined) return [];
  const { employeeId } = target;
  if (employeeId === undefined) return kind === 'fill' ? replacements(planned, [], facts) : [];
  const held = [{ shiftId: target.shiftId, employeeId }];
  switch (kind) {
    case 'give':
      return replacements(planned, held, facts);
    case 'swap':
      return swaps(planned, employeeId, facts);
    case 'move':
      return moves(planned, employeeId, facts);
    case 'fill':
      return [];
  }
}

/** Retire l'affectation choisie, sans remplaçant. */
export function removalOf(target: AdjustmentTarget): ScheduleAdjustmentV1 {
  const { shiftId, employeeId } = target;
  return { removed: employeeId === undefined ? [] : [{ shiftId, employeeId }], added: [] };
}

/** Les verdicts du moteur, rangés pour l'écran. `checks` suit l'ordre de `choices`. */
export function choiceView(
  choices: readonly AdjustmentChoice[],
  checks: readonly AdjustmentCheckV1[],
  facts: PlanningFacts,
): ChoiceView {
  const possible: AdjustmentChoice[] = [];
  const refused: RefusedChoice[] = [];
  const unqualified: RefusedChoice[] = [];
  choices.forEach((choice, index) => {
    const check = checks[index];
    if (check === undefined) return;
    if (check.accepted) {
      possible.push(choice);
      return;
    }
    const line = { name: choice.name, reason: refusalReason(check, facts) };
    if (neverHeldTheSkill(check)) unqualified.push(line);
    else refused.push(line);
  });
  const refusedCount = refused.length + unqualified.length;
  return { possible, refused: [...refused, ...groupedLines(unqualified)], refusedCount };
}

function replacements(
  planned: PlannedShift,
  removed: ScheduleAdjustmentV1['removed'],
  facts: PlanningFacts,
): AdjustmentChoice[] {
  const candidates = facts.employeeIds.filter((id) => !planned.employeeIds.includes(id));
  return candidates.map((employeeId) => {
    const minutes = plannedMinutesOf(employeeId, facts);
    const after = minutes + planned.shift.effectiveMinutes;
    return {
      adjustment: { removed, added: [{ shiftId: planned.shift.id, employeeId }] },
      name: facts.nameOf(employeeId),
      detail: `${durationLabel(minutes)} → ${durationLabel(after)}`,
    };
  });
}

function swaps(
  planned: PlannedShift,
  employeeId: string,
  facts: PlanningFacts,
): AdjustmentChoice[] {
  const shiftId = planned.shift.id;
  const choices: AdjustmentChoice[] = [];
  for (const other of facts.shifts) {
    if (other.employeeIds.includes(employeeId)) continue;
    const otherShiftId = other.shift.id;
    for (const otherId of other.employeeIds) {
      if (planned.employeeIds.includes(otherId)) continue;
      choices.push({
        adjustment: {
          removed: [
            { shiftId, employeeId },
            { shiftId: otherShiftId, employeeId: otherId },
          ],
          added: [
            { shiftId, employeeId: otherId },
            { shiftId: otherShiftId, employeeId },
          ],
        },
        name: facts.nameOf(otherId),
        detail: `Contre ${slotName(other)} · ${other.positionName}`,
      });
    }
  }
  return choices;
}

function moves(
  planned: PlannedShift,
  employeeId: string,
  facts: PlanningFacts,
): AdjustmentChoice[] {
  const places = facts.shifts.filter(
    (other) => missingPeople(other) > 0 && !other.employeeIds.includes(employeeId),
  );
  return places.map((place) => ({
    adjustment: {
      removed: [{ shiftId: planned.shift.id, employeeId }],
      added: [{ shiftId: place.shift.id, employeeId }],
    },
    name: `${slotTitle(place)} · ${place.positionName}`,
    detail: place.hours,
  }));
}

export function plannedMinutesOf(employeeId: string, facts: PlanningFacts): number {
  let minutes = 0;
  for (const planned of facts.shifts) {
    if (planned.employeeIds.includes(employeeId)) minutes += planned.shift.effectiveMinutes;
  }
  return minutes;
}

/** Vrai si la première raison est une habilitation jamais détenue, et non expirée. */
function neverHeldTheSkill(check: AdjustmentCheckV1): boolean {
  const [first] = blockingViolations(check);
  if (first?.ruleId !== 'HABILITATION_REQUISE') return false;
  return first.missingSkills.every((skill) => skill.expiredOn === null);
}

function groupedLines(lines: RefusedChoice[]): RefusedChoice[] {
  if (lines.length < GROUPED_FROM) return lines;
  return [
    {
      name: `${lines.length} personnes sans l’habilitation demandée`,
      reason: lines.map((line) => line.name).join(', '),
    },
  ];
}
