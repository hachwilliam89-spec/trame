import type { ScheduleGenerationV1 } from '@trame/shared/contracts/scheduling';
import { contractRange } from '../absence-view';
import { durationLabel } from '../calendar';
import type { PlanningFacts } from '../planning-facts';
import type { GenerationPair } from './generation-pair';

type Contract = ScheduleGenerationV1['problem']['employees'][number]['contract'];

/** Les heures d'un salarié qui changent, situées dans son contrat tel que le calcul d'après l'a reçu. */
export interface HoursChange {
  employeeId: string;
  name: string;
  /** `28 h → 21 h`. */
  hoursLabel: string;
  /** `au minimum restant de son contrat`, `dans la plage restante de son contrat`. */
  landmark: string;
  /** `21 h, après 7 h d’absence`, `21–35 h, après 7 h d’absence (contrat 28–35 h)`. */
  boundLabel: string;
  contractLabel: string | undefined;
  remainingMinimumLabel: string | undefined;
}

interface Landmark {
  landmark: string;
  boundLabel: string;
}

/** Les salariés dont les heures planifiées changent, par ordre alphabétique. */
export function hoursChanges(pair: GenerationPair): HoursChange[] {
  const before = plannedMinutesOf(pair.before.facts);
  const after = plannedMinutesOf(pair.after.facts);
  const contracts = new Map(
    pair.after.generation.problem.employees.map((employee) => [employee.id, employee.contract]),
  );
  const changes: HoursChange[] = [];
  for (const employeeId of new Set([...before.keys(), ...after.keys()])) {
    const minutesBefore = before.get(employeeId) ?? 0;
    const minutesAfter = after.get(employeeId) ?? 0;
    if (minutesBefore === minutesAfter) continue;
    const contract = contracts.get(employeeId);
    changes.push({
      employeeId,
      name: pair.nameOf(employeeId),
      hoursLabel: `${durationLabel(minutesBefore)} → ${durationLabel(minutesAfter)}`,
      ...landmarkOf(contract, minutesAfter, pair.after.facts.weeklyScaleMinutes),
      contractLabel:
        contract === undefined
          ? undefined
          : contractRange(contract.weeklyMinutesMin, contract.weeklyMinutesMax),
      remainingMinimumLabel:
        contract === undefined ? undefined : durationLabel(remainingMinimumOf(contract)),
    });
  }
  return changes.sort((left, right) => left.name.localeCompare(right.name, 'fr'));
}

/** Le temps effectif planifié de chaque salarié affecté dans la semaine. */
export function plannedMinutesOf(facts: PlanningFacts): Map<string, number> {
  const minutes = new Map<string, number>();
  for (const planned of facts.shifts) {
    for (const employeeId of planned.employeeIds) {
      minutes.set(employeeId, (minutes.get(employeeId) ?? 0) + planned.shift.effectiveMinutes);
    }
  }
  return minutes;
}

/**
 * Le repère des heures d'après : une borne du contrat, le plafond hebdomadaire du calcul, ou la
 * plage entre les bornes. Le minimum est celui que le moteur a jugé, absences retranchées
 * (US-033). Sans la règle des heures prévues au contrat, les heures peuvent sortir de la plage.
 */
function landmarkOf(
  contract: Contract | undefined,
  minutes: number,
  weeklyMaximum: number,
): Landmark {
  if (contract === undefined) return { landmark: 'hors du calcul', boundLabel: '' };
  const minimum = remainingMinimumOf(contract);
  const maximum = contract.weeklyMinutesMax;
  if (minutes === minimum) return minimumLandmark('au minimum', contract);
  if (minutes < minimum) return minimumLandmark('sous le minimum', contract);
  if (minutes === maximum) return boundLandmark('au maximum de son contrat', maximum);
  if (minutes > maximum) return boundLandmark('au-dessus du maximum de son contrat', maximum);
  if (minutes === weeklyMaximum) return boundLandmark('au maximum hebdomadaire', minutes);
  return rangeLandmark(contract);
}

function remainingMinimumOf(contract: Contract): number {
  return Math.max(0, contract.weeklyMinutesMin - contract.absenceMinutes);
}

/** `au minimum de son contrat`, ou `au minimum restant…` quand une absence l'a abaissé. */
function minimumLandmark(position: 'au minimum' | 'sous le minimum', contract: Contract): Landmark {
  const minimum = durationLabel(remainingMinimumOf(contract));
  const absence = contract.absenceMinutes;
  if (absence === 0) return { landmark: `${position} de son contrat`, boundLabel: minimum };
  return {
    landmark: `${position} restant de son contrat`,
    boundLabel: `${minimum}, après ${durationLabel(absence)} d’absence`,
  };
}

function boundLandmark(landmark: string, minutes: number): Landmark {
  return { landmark, boundLabel: durationLabel(minutes) };
}

/**
 * Entre les bornes. Après une absence, la plage part du minimum restant ; celle du contrat reste
 * nommée à part.
 */
function rangeLandmark(contract: Contract): Landmark {
  const contractLabel = contractRange(contract.weeklyMinutesMin, contract.weeklyMinutesMax);
  const absence = contract.absenceMinutes;
  if (absence === 0) return { landmark: 'dans la plage de son contrat', boundLabel: contractLabel };
  const remaining = contractRange(remainingMinimumOf(contract), contract.weeklyMinutesMax);
  return {
    landmark: 'dans la plage restante de son contrat',
    boundLabel: `${remaining}, après ${durationLabel(absence)} d’absence (contrat ${contractLabel})`,
  };
}
