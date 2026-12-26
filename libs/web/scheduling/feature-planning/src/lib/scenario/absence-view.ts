import type { ScheduleGenerationV1 } from '@trame/shared/contracts/scheduling';
import type { AbsenceReasonV1, AbsenceV1 } from '@trame/shared/contracts/staff';
import {
  absenceKey,
  nextDay,
  siteInstant,
  siteTime,
  touchesSchedule,
  type AbsencePeriod,
  type ChangeRefusal,
  type AbsenceChange,
  type PlanningCatalog,
  type SuggestedAbsence,
} from '@trame/web/scheduling/data-access';
import { localDateOf, previousDay, shortDateLabel, shortDayLabel, weekDays } from '../calendar';
import { limitNotice, type RefusalNotice } from './scenario-view';

/** Une absence de la semaine dans la liste du panneau. */
export interface AbsenceRow {
  absence: AbsenceV1;
  name: string;
  /** `Le lun. 7 (journée) · Congé`. */
  detail: string;
  /** `Supprimer l’absence de Yanis Morel, le lun. 7 (journée)`. */
  deleteLabel: string;
  /** Pourquoi l'absence ne compte pas parmi les modifications ; vide sinon. */
  note: string;
}

/** Ce que le formulaire de déclaration contient, tel que saisi. */
export interface AbsenceForm {
  employeeId: string;
  firstDay: string;
  lastDay: string;
  wholeDays: boolean;
  /** Heure de début le premier jour, et de fin le dernier, sans « journées entières ». */
  startTime: string;
  endTime: string;
  reason: AbsenceReasonV1;
}

const MIDNIGHT = '00:00';

/** Les motifs du contrat : des catégories, sans détail médical (US-033). */
export const ABSENCE_REASONS: { id: AbsenceReasonV1; label: string }[] = [
  { id: 'LEAVE', label: 'Congé' },
  { id: 'SICK_LEAVE', label: 'Arrêt de travail' },
  { id: 'TRAINING', label: 'Formation' },
  { id: 'OTHER', label: 'Autre' },
];

export function emptyAbsenceForm(catalog: PlanningCatalog, weekStartsOn: string): AbsenceForm {
  return {
    employeeId: catalog.employees.at(0)?.id ?? '',
    firstDay: weekStartsOn,
    lastDay: weekStartsOn,
    wholeDays: true,
    startTime: '06:00',
    endTime: '10:00',
    reason: 'LEAVE',
  };
}

/** La fiche telle qu'elle s'ouvre : vide, ou remplie avec l'absence qu'un guide propose. */
export function initialAbsenceForm(
  catalog: PlanningCatalog,
  weekStartsOn: string,
  suggestion: SuggestedAbsence | undefined,
): AbsenceForm {
  const empty = emptyAbsenceForm(catalog, weekStartsOn);
  if (suggestion === undefined) return empty;
  const { employeeId, day, reason } = suggestion;
  return { ...empty, employeeId, firstDay: day, lastDay: day, reason };
}

export function absenceRows(
  absences: AbsenceV1[],
  catalog: PlanningCatalog,
  weekStartsOn: string,
  schedule: ScheduleGenerationV1 | null,
): AbsenceRow[] {
  const ordered = [...absences].sort(
    (left, right) => Date.parse(left.startsAt) - Date.parse(right.startsAt),
  );
  return ordered.map((absence) => {
    const period = periodLabel(absence, catalog.site.timeZone, weekStartsOn);
    const reason = ABSENCE_REASONS.find(({ id }) => id === absence.reason)?.label ?? '';
    const isIgnored = schedule !== null && !touchesSchedule(absence, schedule);
    const name = employeeName(absence.employeeId, catalog);
    return {
      absence,
      name,
      deleteLabel: `Supprimer l’absence de ${name}, ${period}`,
      detail: `${period.charAt(0).toUpperCase()}${period.slice(1)} · ${reason}`,
      note: isIgnored ? 'Ne touche aucun créneau du planning affiché.' : '',
    };
  });
}

/** Ce qui empêche de déclarer l'absence ; `undefined` si la saisie est complète. */
export function absenceFormError(
  form: AbsenceForm,
  absences: AbsenceV1[],
  timeZone: string,
): string | undefined {
  if (!form.wholeDays && (form.startTime === '' || form.endTime === '')) {
    return 'Renseignez les deux heures.';
  }
  const period = absencePeriodOf(form, timeZone);
  if (Date.parse(period.endsAt) <= Date.parse(period.startsAt)) {
    return 'La fin doit suivre le début.';
  }
  const key = absenceKey(period);
  if (absences.some((absence) => absenceKey(absence) === key)) {
    return 'Cette absence est déjà déclarée.';
  }
  return undefined;
}

/** Des journées entières finissent à minuit le lendemain du dernier jour, à l'heure du site. */
export function absencePeriodOf(form: AbsenceForm, timeZone: string): AbsencePeriod {
  const { employeeId, firstDay, lastDay } = form;
  if (form.wholeDays) {
    return {
      employeeId,
      startsAt: siteInstant(firstDay, MIDNIGHT, timeZone),
      endsAt: siteInstant(nextDay(lastDay), MIDNIGHT, timeZone),
    };
  }
  return {
    employeeId,
    startsAt: siteInstant(firstDay, form.startTime, timeZone),
    endsAt: siteInstant(lastDay, form.endTime, timeZone),
  };
}

/** `le lun. 7 (journée)`, `du lun. 7 à 06:00 au mer. 9 à 10:00`. */
export function periodLabel(
  period: Pick<AbsencePeriod, 'startsAt' | 'endsAt'>,
  timeZone: string,
  weekStartsOn: string,
): string {
  const { startsAt, endsAt } = period;
  const day = (date: string) => dayLabel(date, weekStartsOn);
  const firstDay = localDateOf(startsAt, timeZone);
  const endDay = localDateOf(endsAt, timeZone);
  const startTime = siteTime(startsAt, timeZone);
  const endTime = siteTime(endsAt, timeZone);
  if (startTime === MIDNIGHT && endTime === MIDNIGHT) {
    const lastDay = previousDay(endDay);
    if (firstDay === lastDay) return `le ${day(firstDay)} (journée)`;
    return `du ${day(firstDay)} au ${day(lastDay)} (journées entières)`;
  }
  if (firstDay === endDay) return `le ${day(firstDay)}, de ${startTime} à ${endTime}`;
  return `du ${day(firstDay)} à ${startTime} au ${day(endDay)} à ${endTime}`;
}

export function employeeName(employeeId: string, catalog: PlanningCatalog): string {
  const employee = catalog.employees.find(({ id }) => id === employeeId);
  return employee === undefined ? 'Salarié inconnu' : `${employee.firstName} ${employee.lastName}`;
}

export function absenceRefusalNotice(
  { reason, change, retryAt }: ChangeRefusal<AbsenceChange>,
  catalog: PlanningCatalog,
  weekStartsOn: string,
): RefusalNotice {
  const period = change.kind === 'delete' ? change.absence : change.period;
  const when = periodLabel(period, catalog.site.timeZone, weekStartsOn);
  const what = `${employeeName(period.employeeId, catalog)}, ${when}`;
  const subject = change.kind === 'delete' ? 'La suppression' : 'L’absence';
  if (reason === 'limited') return limitNotice(what, retryAt);
  if (reason === 'refused') {
    return {
      title: `${subject} n’est pas acceptée.`,
      text: `Les absences enregistrées ne changent pas (${what}).`,
      actionLabel: undefined,
    };
  }
  return {
    title: `${subject} n’est pas enregistrée.`,
    text: `Elle ne compte pas dans le prochain calcul (${what}).`,
    actionLabel: 'Réessayer',
  };
}

/** Un jour d'une autre semaine porte son mois : `lun. 14 déc.`. */
function dayLabel(date: string, weekStartsOn: string): string {
  const isInWeek = weekDays(weekStartsOn).some((day) => day.date === date);
  return isInWeek ? shortDayLabel(date) : shortDateLabel(date);
}
