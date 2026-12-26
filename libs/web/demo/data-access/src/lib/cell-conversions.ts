import type { CellValue } from './workbook';

/**
 * D'une cellule Excel vers la valeur du contrat. `undefined` : la cellule ne contient pas ce qui
 * est attendu. Le contrat zod la refuse alors, comme il refuse une valeur hors limites.
 */
export type CellConversion = (value: CellValue) => unknown;

/** Excel compte les heures à partir de 1900 (1904 sur d'anciens Mac) : avant 1905, pas de date. */
const FIRST_REAL_DATE = Date.UTC(1905, 0, 1);
const MILLISECONDS_PER_MINUTE = 60_000;
const MINUTES_PER_DAY = 1440;
const MINUTES_PER_HOUR = 60;
/** 7,1 × 60 ne donne pas exactement 426 en virgule flottante. */
const ROUNDING_TOLERANCE = 1e-6;

const WEEKDAYS = new Map([
  ['lundi', 'monday'],
  ['mardi', 'tuesday'],
  ['mercredi', 'wednesday'],
  ['jeudi', 'thursday'],
  ['vendredi', 'friday'],
  ['samedi', 'saturday'],
  ['dimanche', 'sunday'],
]);

export function toText(value: CellValue): string | undefined {
  if (typeof value === 'number') return String(value);
  return typeof value === 'string' ? value.trim() : undefined;
}

/** Plusieurs compétences dans une cellule, séparées par un point-virgule. */
export function toSkills(value: CellValue): string[] | undefined {
  if (value === null) return [];
  return toText(value)
    ?.split(';')
    .map((skill) => skill.trim())
    .filter((skill) => skill !== '');
}

/** Un nombre, ou un nombre qu'Excel a gardé comme du texte : `35,5`. */
export function toNumber(value: CellValue): number | undefined {
  if (typeof value === 'number') return value;
  if (typeof value !== 'string' || !/^\d+([.,]\d+)?$/.test(value.trim())) return undefined;
  return Number(value.trim().replace(',', '.'));
}

export function toRequiredCount(value: CellValue): number | undefined {
  return value === null ? 0 : toNumber(value);
}

export function toMinutesFromHours(value: CellValue): number | undefined {
  const hours = toNumber(value);
  if (hours === undefined) return undefined;
  const minutes = hours * MINUTES_PER_HOUR;
  const wholeMinutes = Math.round(minutes);
  return Math.abs(minutes - wholeMinutes) < ROUNDING_TOLERANCE ? wholeMinutes : undefined;
}

/** `06:00`, que la cellule contienne ce texte ou une heure d'Excel. */
export function toLocalTime(value: CellValue): string | undefined {
  if (value instanceof Date) return timeOfDay(value);
  if (typeof value !== 'string') return undefined;
  return value.trim().padStart('06:00'.length, '0');
}

/** `2028-06-30`, ou `null` pour une cellule vide : l'habilitation n'expire pas. */
export function toExpiryDate(value: CellValue): string | null | undefined {
  if (value === null) return null;
  if (value instanceof Date) return calendarDate(value);
  const [, day, month, year] = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(value).trim()) ?? [];
  if (day === undefined || month === undefined || year === undefined) return undefined;
  return `${year}-${month}-${day}`;
}

export function toWeekday(value: CellValue): string | undefined {
  return WEEKDAYS.get(toText(value)?.toLowerCase() ?? '');
}

/** La bibliothèque rend les dates et les heures d'Excel en UTC, sans fuseau à appliquer. */
function calendarDate(date: Date): string | undefined {
  if (!(date.getTime() >= FIRST_REAL_DATE)) return undefined;
  return date.toISOString().slice(0, '2028-06-30'.length);
}

function timeOfDay(date: Date): string | undefined {
  if (!(date.getTime() < FIRST_REAL_DATE)) return undefined;
  // Excel garde une heure comme une fraction de jour : 06:00 peut revenir à 05:59:59,999.
  const minutesSinceEpoch = Math.round(date.getTime() / MILLISECONDS_PER_MINUTE);
  // Avant 1970, ce nombre est négatif, et `%` garde ce signe.
  const minuteOfDay = ((minutesSinceEpoch % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
  const hours = Math.floor(minuteOfDay / MINUTES_PER_HOUR);
  return `${twoDigits(hours)}:${twoDigits(minuteOfDay % MINUTES_PER_HOUR)}`;
}

function twoDigits(value: number): string {
  return String(value).padStart(2, '0');
}
