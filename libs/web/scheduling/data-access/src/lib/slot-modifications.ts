import type { ShiftTemplateV1 } from '@trame/shared/contracts/organization';
import type { SchedulingProblemV1 } from '@trame/shared/contracts/scheduling';
import { siteTime } from './site-time';

/** Les horaires d'un créneau, à l'heure du site. */
export interface SlotHours {
  startTime: string;
  endTime: string;
  breakStartTime: string;
  breakMinutes: number;
}

/** Un créneau dont les horaires enregistrés diffèrent de ceux du calcul. */
export interface SlotModification {
  kind: 'slot';
  /** L'identifiant du créneau type. */
  key: string;
  before: SlotHours;
  after: SlotHours;
}

const MINUTE = 60_000;

export function slotHours(template: ShiftTemplateV1): SlotHours {
  return {
    startTime: template.startTime,
    endTime: template.endTime,
    breakStartTime: template.break.startTime,
    breakMinutes: template.break.durationMinutes,
  };
}

export function sameHours(first: SlotHours, second: SlotHours): boolean {
  const sameSlot = first.startTime === second.startTime && first.endTime === second.endTime;
  const sameBreak =
    first.breakStartTime === second.breakStartTime && first.breakMinutes === second.breakMinutes;
  return sameSlot && sameBreak;
}

/**
 * Un créneau vaut pour tous les jours : il est modifié si aucun de ses jours calculés n'a ses
 * horaires actuels. Un seul jour différent ne prouve rien : une nuit de changement d'heure décale
 * les heures lues dans l'instantané.
 */
export function slotModifications(
  problem: SchedulingProblemV1,
  templates: ShiftTemplateV1[],
): SlotModification[] {
  const modifications: SlotModification[] = [];
  for (const template of templates) {
    const after = slotHours(template);
    const calculated = problem.shifts
      .filter((shift) => shift.shiftTemplateId === template.id)
      .map((shift) => calculatedHours(shift, problem.timeZone, after));
    const before = calculated.at(0);
    if (before === undefined || calculated.some((hours) => sameHours(hours, after))) continue;
    modifications.push({ kind: 'slot', key: template.id, before, after });
  }
  return modifications;
}

/** Un calcul plus ancien ne garde pas la pause : elle est alors supposée inchangée. */
function calculatedHours(
  shift: SchedulingProblemV1['shifts'][number],
  timeZone: string,
  current: SlotHours,
): SlotHours {
  const hours = {
    startTime: siteTime(shift.startsAt, timeZone),
    endTime: siteTime(shift.endsAt, timeZone),
  };
  const shiftBreak = shift.breaks?.at(0);
  if (shiftBreak === undefined) {
    const { breakStartTime, breakMinutes } = current;
    return { ...hours, breakStartTime, breakMinutes };
  }
  const elapsed = Date.parse(shiftBreak.endsAt) - Date.parse(shiftBreak.startsAt);
  return {
    ...hours,
    breakStartTime: siteTime(shiftBreak.startsAt, timeZone),
    breakMinutes: elapsed / MINUTE,
  };
}
