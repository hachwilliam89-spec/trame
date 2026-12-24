/*
 * Heures locales du site, sans Temporal : tous les navigateurs pris en charge ne l'ont pas encore.
 * Une horloge murale est représentée par le même jour et la même heure en UTC.
 */
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

/** Heure d'un instant à l'horloge du site : `06:00`. */
export function siteTime(instant: string, timeZone: string): string {
  return new Date(wallClock(Date.parse(instant), timeZone)).toISOString().slice(11, 16);
}

/**
 * L'instant UTC d'un jour et d'une heure du site : le premier où son horloge les affiche, ou
 * affiche plus tard. C'est la règle de l'API : une heure répétée désigne sa première occurrence,
 * une heure sautée l'instant du saut.
 */
export function siteInstant(date: string, time: string, timeZone: string): string {
  const wanted = Date.parse(`${date}T${time}:00Z`);
  const offsets = [wanted - DAY, wanted + DAY].map(
    (instant) => wallClock(instant, timeZone) - instant,
  );
  let instant = wanted - Math.max(...offsets);
  while (wallClock(instant, timeZone) < wanted) instant += MINUTE;
  return new Date(instant).toISOString().replace('.000Z', 'Z');
}

/** Le lendemain d'un jour civil : `2026-12-08` pour `2026-12-07`. */
export function nextDay(date: string): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + DAY).toISOString().slice(0, 10);
}

/** Vrai si les deux périodes, fins exclues, ont au moins un instant en commun. */
export function overlaps(
  first: { startsAt: string; endsAt: string },
  second: { startsAt: string; endsAt: string },
): boolean {
  const startsBeforeTheEnd = Date.parse(first.startsAt) < Date.parse(second.endsAt);
  return startsBeforeTheEnd && Date.parse(second.startsAt) < Date.parse(first.endsAt);
}

/** Ce que l'horloge du site affiche à un instant, à la minute. */
function wallClock(instant: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-CA', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone,
  }).formatToParts(new Date(instant));
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((candidate) => candidate.type === type)?.value ?? '';
  const date = `${part('year')}-${part('month')}-${part('day')}`;
  return Date.parse(`${date}T${part('hour')}:${part('minute')}:00Z`);
}
