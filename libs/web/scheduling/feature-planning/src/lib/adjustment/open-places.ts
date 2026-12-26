import type { PlannedShift, PlanningFacts } from '../planning-facts';

/** Un créneau auquel il manque quelqu'un : une case de la ligne « Places à pourvoir ». */
export interface OpenPlace {
  shiftId: string;
  date: string;
  /** `06–13:20`. */
  compactHours: string;
  positionName: string;
  /** Nombre de personnes manquantes. */
  count: number;
  /** `Place à pourvoir, samedi matin, Cariste, 2 places` : lu par les lecteurs d'écran. */
  ariaLabel: string;
}

export function openPlaces(facts: PlanningFacts): OpenPlace[] {
  const places: OpenPlace[] = [];
  for (const planned of facts.shifts) {
    const count = missingPeople(planned);
    if (count === 0) continue;
    places.push({
      shiftId: planned.shift.id,
      date: planned.day.date,
      compactHours: planned.kind.compactHours,
      positionName: planned.positionName,
      count,
      ariaLabel: `Place à pourvoir, ${slotName(planned)}, ${planned.positionName}, ${count} place${count > 1 ? 's' : ''}`,
    });
  }
  return places;
}

export function missingPeople(planned: PlannedShift): number {
  return Math.max(planned.shift.requiredCount - planned.employeeIds.length, 0);
}

/** `samedi matin`, au milieu d'une phrase. */
export function slotName(planned: PlannedShift): string {
  return `${planned.day.name} ${planned.kind.label}`.toLocaleLowerCase('fr');
}

/** `Samedi matin`, en début de phrase. */
export function slotTitle(planned: PlannedShift): string {
  return capitalized(slotName(planned));
}

export function capitalized(text: string): string {
  return text.charAt(0).toLocaleUpperCase('fr') + text.slice(1);
}
