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
  /** `au minimum restant de son contrat`, `dans la plage de son contrat`. */
  landmark: string;
  /** `21 h, après 7 h d’absence`, `28–40 h`. */
  boundLabel: string;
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
    changes.push({
      employeeId,
      name: pair.nameOf(employeeId),
      hoursLabel: `${durationLabel(minutesBefore)} → ${durationLabel(minutesAfter)}`,
      ...landmarkOf(contracts.get(employeeId), minutesAfter, pair.after.facts.weeklyScaleMinutes),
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
 * Le repère des heures d'après : une borne du contrat, le plafond hebdomadaire du calcul, ou
 * entre les deux. Le minimum est celui que le moteur a jugé, absences retranchées (US-033).
 */
function landmarkOf(
  contract: Contract | undefined,
  minutes: number,
  weeklyMaximum: number,
): Landmark {
  if (contract === undefined) return { landmark: 'hors du calcul', boundLabel: '' };
  const absence = contract.absenceMinutes;
  const remainingMinimum = Math.max(0, contract.weeklyMinutesMin - absence);
  if (minutes === remainingMinimum) return minimumLandmark(remainingMinimum, absence);
  if (minutes === contract.weeklyMinutesMax) {
    return { landmark: 'au maximum de son contrat', boundLabel: durationLabel(minutes) };
  }
  if (minutes === weeklyMaximum) {
    return { landmark: 'au maximum hebdomadaire', boundLabel: durationLabel(minutes) };
  }
  return {
    landmark: 'dans la plage de son contrat',
    boundLabel: contractRange(contract.weeklyMinutesMin, contract.weeklyMinutesMax),
  };
}

function minimumLandmark(remainingMinimum: number, absenceMinutes: number): Landmark {
  if (absenceMinutes === 0) {
    return { landmark: 'au minimum de son contrat', boundLabel: durationLabel(remainingMinimum) };
  }
  return {
    landmark: 'au minimum restant de son contrat',
    boundLabel: `${durationLabel(remainingMinimum)}, après ${durationLabel(absenceMinutes)} d’absence`,
  };
}
