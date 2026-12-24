import type { ScheduleGenerationV1 } from '@trame/shared/contracts/scheduling';
import type { AbsenceV1, EmployeeAbsenceValuationV1 } from '@trame/shared/contracts/staff';
import { nextDay, overlaps, siteInstant } from './site-time';

/** L'absence d'un salarié, sans son motif : l'instantané du calcul ne le connaît pas. */
export interface AbsencePeriod {
  employeeId: string;
  startsAt: string;
  /** Exclue. */
  endsAt: string;
}

/** Les absences de la semaine, et les heures qu'elles retranchent des minimums. */
export interface WeekAbsences {
  absences: AbsenceV1[];
  valuations: EmployeeAbsenceValuationV1[];
}

/**
 * Une absence que le prochain calcul lira autrement. `returned` : le salarié était hors du calcul
 * à cause d'une absence sans durée valorisée, et n'en a plus ; le calcul n'en garde pas la
 * période. `revalued` : le minimum contractuel change, mais aucune absence listée ne l'explique ;
 * `null` quand la durée reste à définir.
 */
export type AbsenceModification =
  | { kind: 'absence'; change: 'declared'; key: string; period: AbsencePeriod; absence: AbsenceV1 }
  | { kind: 'absence'; change: 'deleted'; key: string; period: AbsencePeriod }
  | { kind: 'absence'; change: 'returned'; key: string; employeeId: string }
  | {
      kind: 'absence';
      change: 'revalued';
      key: string;
      employeeId: string;
      before: number;
      after: number | null;
    };

const DAYS_IN_WEEK = 7;

/** Le même salarié sur les mêmes instants, quelle que soit l'écriture de leur décalage. */
export function absenceKey(period: AbsencePeriod): string {
  const { employeeId, startsAt, endsAt } = period;
  return ['absence', employeeId, Date.parse(startsAt), Date.parse(endsAt)].join('/');
}

/** Vrai si l'absence touche un créneau du calcul : les autres n'agissent que sur les minimums. */
export function touchesSchedule(period: AbsencePeriod, schedule: ScheduleGenerationV1): boolean {
  return schedule.problem.shifts.some((shift) => overlaps(period, shift));
}

export function absenceModifications(
  schedule: ScheduleGenerationV1,
  current: WeekAbsences,
): AbsenceModification[] {
  const { absences } = current;
  const relevant = absences.filter((absence) => touchesSchedule(absence, schedule));
  const calculated = calculatedAbsences(schedule);
  const calculatedKeys = new Set(calculated.map(absenceKey));
  const currentKeys = new Set(relevant.map(absenceKey));
  const compared = new Set(schedule.problem.employees.map((employee) => employee.id));
  const added = relevant
    .filter((absence) => compared.has(absence.employeeId))
    .filter((absence) => !calculatedKeys.has(absenceKey(absence)));
  const removed = calculated.filter((period) => !currentKeys.has(absenceKey(period)));
  const explained = new Set([...added, ...removed].map((period) => period.employeeId));
  return [
    ...added.map(declared),
    ...removed.map((period) => ({
      kind: 'absence' as const,
      change: 'deleted' as const,
      key: absenceKey(period),
      period,
    })),
    ...valuationModifications(schedule, current, explained),
    ...excludedModifications(schedule, current),
  ];
}

/**
 * Une absence sans créneau peut quand même changer le calcul : la référence figée du salarié la
 * valorise, et son minimum contractuel baisse d'autant (US-033). `explained` : les salariés dont
 * une absence listée explique déjà l'écart.
 */
function valuationModifications(
  schedule: ScheduleGenerationV1,
  { absences, valuations }: WeekAbsences,
  explained: Set<string>,
): AbsenceModification[] {
  const modifications: AbsenceModification[] = [];
  for (const { id: employeeId, contract } of schedule.problem.employees) {
    const valuation = valuations.find((candidate) => candidate.employeeId === employeeId);
    const before = contract.absenceMinutes;
    const after = valuation === undefined ? 0 : valuation.absenceMinutes;
    if (after === before || explained.has(employeeId)) continue;
    const added = absences
      .filter((absence) => absence.employeeId === employeeId)
      .filter((absence) => isDeclaredAfter(absence, schedule));
    modifications.push(...added.map(declared));
    if (added.length > 0) continue;
    const key = `absence/${employeeId}/revalued`;
    modifications.push({
      kind: 'absence',
      change: 'revalued',
      key,
      employeeId,
      before,
      after,
    });
  }
  return modifications;
}

function isDeclaredAfter(absence: AbsenceV1, schedule: ScheduleGenerationV1): boolean {
  return Date.parse(absence.createdAt) > Date.parse(schedule.createdAt);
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
 * Un salarié écarté faute de durée d'absence n'est pas dans l'instantané. Il y revient dès que sa
 * valorisation actuelle est définie, même s'il garde d'autres absences ; sans absence, l'API n'en
 * rend aucune. La date de déclaration distingue ses absences nouvelles.
 */
function excludedModifications(
  schedule: ScheduleGenerationV1,
  { absences, valuations }: WeekAbsences,
): AbsenceModification[] {
  const modifications: AbsenceModification[] = [];
  for (const { employeeId, reason } of schedule.excludedEmployees) {
    if (reason !== 'ABSENCE_VALUATION_TO_DEFINE') continue;
    const added = absences
      .filter((absence) => absence.employeeId === employeeId)
      .filter((absence) => isDeclaredAfter(absence, schedule));
    modifications.push(...added.map(declared));
    const valuation = valuations.find((candidate) => candidate.employeeId === employeeId);
    if (valuation?.status === 'TO_DEFINE') continue;
    const key = `absence/${employeeId}/returned`;
    modifications.push({ kind: 'absence', change: 'returned', key, employeeId });
  }
  return modifications;
}

function declared(absence: AbsenceV1): AbsenceModification {
  const { employeeId, startsAt, endsAt } = absence;
  const period = { employeeId, startsAt, endsAt };
  return { kind: 'absence', change: 'declared', key: absenceKey(period), period, absence };
}
