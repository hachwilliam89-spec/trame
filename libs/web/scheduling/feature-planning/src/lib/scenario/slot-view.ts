import type { ShiftTemplateV1 } from '@trame/shared/contracts/organization';
import type { ChangeRefusal, SlotChange, SlotHours } from '@trame/web/scheduling/data-access';
import { durationLabel } from '../calendar';
import { limitNotice, type RefusalNotice } from './scenario-view';

const MINUTES_PER_DAY = 24 * 60;

/** Les horaires en cours de saisie ; un champ vidé vaut `''` ou `NaN`. */
export function slotError(hours: SlotHours): string | undefined {
  const isFilled = [hours.startTime, hours.endTime, hours.breakStartTime].every(
    (time) => time !== '',
  );
  if (!isFilled || !Number.isInteger(hours.breakMinutes) || hours.breakMinutes < 1) {
    return 'Renseignez les quatre valeurs.';
  }
  if (hours.startTime === hours.endTime) return 'Le début et la fin doivent être différents.';
  const breakStart = minutesAfterStart(hours.breakStartTime, hours);
  if (breakStart + hours.breakMinutes > amplitude(hours)) {
    return 'La pause doit tomber pendant le créneau.';
  }
  return undefined;
}

/** `7 h effectives`, un jour sans changement d'heure ; vide si la saisie est refusée. */
export function effectiveLabel(hours: SlotHours): string {
  if (slotError(hours) !== undefined) return '';
  return `${durationLabel(amplitude(hours) - hours.breakMinutes)} effectives`;
}

/** `06:00–13:20, pause de 20 min à 10:00`. */
export function hoursLabel(hours: SlotHours): string {
  return `${rangeLabel(hours)}, pause de ${hours.breakMinutes} min à ${hours.breakStartTime}`;
}

/** `06:00–13:20 → 06:00–14:20` : seulement ce qui change. */
export function hoursChangeLabel(before: SlotHours, after: SlotHours): string {
  const changes: string[] = [];
  if (rangeLabel(before) !== rangeLabel(after)) {
    changes.push(`${rangeLabel(before)} → ${rangeLabel(after)}`);
  }
  if (breakLabel(before) !== breakLabel(after)) {
    changes.push(`pause ${breakLabel(before)} → ${breakLabel(after)}`);
  }
  return changes.join(', ');
}

export function slotRefusalNotice(
  { reason, change, retryAt }: ChangeRefusal<SlotChange>,
  templates: ShiftTemplateV1[],
): RefusalNotice {
  const label = templates.find(({ id }) => id === change.shiftTemplateId)?.label ?? 'Créneau';
  const what = `${label} : ${hoursLabel(change.hours)}`;
  switch (reason) {
    case 'conflict':
      return {
        title: 'Ces horaires ont changé entre-temps.',
        text: `Vos horaires (${what}) n’ont pas été enregistrés. Les horaires actuels sont affichés.`,
        actionLabel: 'Remettre mes horaires',
      };
    case 'refused':
      return {
        title: 'Ces horaires ne sont pas acceptés.',
        text: `Les horaires enregistrés ne changent pas (${what}).`,
        actionLabel: undefined,
      };
    case 'limited':
      return limitNotice(what, retryAt);
    case 'failed':
      return {
        title: 'Les horaires ne sont pas enregistrés.',
        text: `Ils ne comptent pas dans le prochain calcul (${what}).`,
        actionLabel: 'Réessayer',
      };
  }
}

function rangeLabel({ startTime, endTime }: SlotHours): string {
  return `${startTime}–${endTime}`;
}

function breakLabel({ breakMinutes, breakStartTime }: SlotHours): string {
  return `${breakMinutes} min à ${breakStartTime}`;
}

function amplitude(hours: SlotHours): number {
  return minutesAfterStart(hours.endTime, hours);
}

/** Une heure plus tôt que le début désigne le lendemain : 02:00 est 4 h après 22:00. */
function minutesAfterStart(time: string, { startTime }: SlotHours): number {
  const difference = minutesOfDay(time) - minutesOfDay(startTime);
  return difference < 0 ? difference + MINUTES_PER_DAY : difference;
}

function minutesOfDay(time: string): number {
  const [hours = 0, minutes = 0] = time.split(':').map(Number);
  return hours * 60 + minutes;
}
