import type { ScheduleGenerationV1 } from '@trame/shared/contracts/scheduling';
import type { AbsenceV1 } from '@trame/shared/contracts/staff';
import { nextDay, overlaps, siteInstant } from './site-time';

/** L'absence d'un salarié, sans son motif : l'instantané du calcul ne le connaît pas. */
export interface AbsencePeriod {
  employeeId: string;
  startsAt: string;
  /** Exclue. */
  endsAt: string;
}

/**
 * Une absence que le prochain calcul lira autrement. `returned` : le salarié était hors du calcul
 * à cause d'une absence sans durée valorisée, qui n'existe plus ; le calcul n'en garde pas la
 * période.
 */
export type AbsenceModification =
  | { kind: 'absence'; change: 'declared'; key: string; period: AbsencePeriod; absence: AbsenceV1 }
  | { kind: 'absence'; change: 'deleted'; key: string; period: AbsencePeriod }
  | { kind: 'absence'; change: 'returned'; key: string; employeeId: string };

const DAYS_IN_WEEK = 7;

/** Le même salarié sur les mêmes instants, quelle que soit l'écriture de leur décalage. */
export function absenceKey(period: AbsencePeriod): string {
  const { employeeId, startsAt, endsAt } = period;
  return ['absence', employeeId, Date.parse(startsAt), Date.parse(endsAt)].join('/');
}

/** Vrai si l'absence touche un créneau du calcul : le moteur ne lit pas les autres. */
export function touchesSchedule(period: AbsencePeriod, schedule: ScheduleGenerationV1): boolean {
  return schedule.problem.shifts.some((shift) => overlaps(period, shift));
}

export function absenceModifications(
  schedule: ScheduleGenerationV1,
  absences: AbsenceV1[],
): AbsenceModification[] {
  const relevant = absences.filter((absence) => touchesSchedule(absence, schedule));
  const calculated = calculatedAbsences(schedule);
  const calculatedKeys = new Set(calculated.map(absenceKey));
  const currentKeys = new Set(relevant.map(absenceKey));
  const compared = new Set(schedule.problem.employees.map((employee) => employee.id));
  return [
    ...relevant
      .filter((absence) => compared.has(absence.employeeId))
      .filter((absence) => !calculatedKeys.has(absenceKey(absence)))
      .map(declared),
    ...calculated
      .filter((period) => !currentKeys.has(absenceKey(period)))
      .map((period) => ({
        kind: 'absence' as const,
        change: 'deleted' as const,
        key: absenceKey(period),
        period,
      })),
    ...excludedModifications(schedule, relevant),
  ];
}

/** Les absences de l'instantané, limitées à la semaine : l'API n'en liste pas d'autres. */
function calculatedAbsences(schedule: ScheduleGenerationV1): AbsencePeriod[] {
  const { weekStartsOn, timeZone, employees } = schedule.problem;
  let nextMonday = weekStartsOn;
  for (let day = 0; day < DAYS_IN_WEEK; day += 1) nextMonday = nextDay(nextMonday);
  const week = {
    startsAt: siteInstant(weekStartsOn, '00:00', timeZone),
    endsAt: siteInstant(nextMonday, '00:00', timeZone),
  };
  const periods: AbsencePeriod[] = [];
  for (const employee of employees) {
    for (const { startsAt, endsAt } of employee.unavailabilities) {
      const period = { employeeId: employee.id, startsAt, endsAt };
      if (overlaps(period, week)) periods.push(period);
    }
  }
  return periods;
}

/**
 * Un salarié écarté faute de durée d'absence n'est pas dans l'instantané : seule la date de
 * déclaration distingue l'absence déjà connue du calcul d'une absence nouvelle.
 */
function excludedModifications(
  schedule: ScheduleGenerationV1,
  absences: AbsenceV1[],
): AbsenceModification[] {
  const modifications: AbsenceModification[] = [];
  const calculatedAt = Date.parse(schedule.createdAt);
  for (const { employeeId, reason } of schedule.excludedEmployees) {
    if (reason !== 'ABSENCE_VALUATION_TO_DEFINE') continue;
    const own = absences.filter((absence) => absence.employeeId === employeeId);
    const isNew = (absence: AbsenceV1) => Date.parse(absence.createdAt) > calculatedAt;
    modifications.push(...own.filter(isNew).map(declared));
    if (own.every(isNew)) {
      const key = `absence/${employeeId}/returned`;
      modifications.push({ kind: 'absence', change: 'returned', key, employeeId });
    }
  }
  return modifications;
}

function declared(absence: AbsenceV1): AbsenceModification {
  const { employeeId, startsAt, endsAt } = absence;
  const period = { employeeId, startsAt, endsAt };
  return { kind: 'absence', change: 'declared', key: absenceKey(period), period, absence };
}
