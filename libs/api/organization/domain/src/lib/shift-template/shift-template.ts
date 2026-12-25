import type { TimeZone } from '../site/time-zone';
import {
  type InstantInterval,
  intersectionOf,
  minutesBetween,
  overlapMinutes,
} from './instant-interval';
import { instantOfLocalTime, isWholeMinute, wallClockMinutesBetween } from './local-time';
import type { ShiftBreak } from './shift-break';
import {
  BlankShiftTemplateLabelError,
  BreakOutsideShiftError,
  EmptyShiftError,
} from './shift-template.errors';

export interface ShiftTemplateProperties {
  id: string;
  organizationId: string;
  siteId: string;
  label: string;
  /** Heures locales du site. Une fin plus tôt que le début signifie le lendemain. */
  start: Temporal.PlainTime;
  end: Temporal.PlainTime;
  /** Règle métier (US-030) : un créneau type a toujours une pause positionnée. */
  break: ShiftBreak;
  createdAt: Temporal.Instant;
  /** Numéro de la définition : 1 à la création, +1 à chaque redéfinition (US-094). */
  revision: number;
  updatedAt: Temporal.Instant;
}

/** Ce qu'une redéfinition remplace : tout le créneau, sauf son identité (US-094). */
export interface ShiftTemplateDefinition {
  label: string;
  start: Temporal.PlainTime;
  end: Temporal.PlainTime;
  break: ShiftBreak;
}

/** Les heures d'un créneau, sans son libellé ni son identité. */
export type ShiftHours = Pick<ShiftTemplateDefinition, 'start' | 'end' | 'break'>;

/** Durées réelles d'un créneau commencé à une date donnée. */
export interface ShiftDurations {
  startsAt: Temporal.Instant;
  endsAt: Temporal.Instant;
  /** Temps réellement écoulé entre le début et la fin, changement d'heure compris. */
  amplitudeMinutes: number;
  /** Partie de la pause qui tombe pendant le créneau. */
  breakMinutes: number;
  /** Amplitude moins la pause. */
  effectiveMinutes: number;
  /**
   * Partie de la pause comprise dans le créneau, en instants. Vide (début égal à la fin) quand un
   * changement d'heure la repousse hors du créneau.
   */
  breakStartsAt: Temporal.Instant;
  breakEndsAt: Temporal.Instant;
}

/** Créneau type d'un site (« Nuit », 22 h–6 h, pause de 30 min à 2 h), défini en heure locale. */
export class ShiftTemplate {
  readonly id: string;
  readonly organizationId: string;
  readonly siteId: string;
  readonly label: string;
  readonly start: Temporal.PlainTime;
  readonly end: Temporal.PlainTime;
  readonly break: ShiftBreak;
  readonly createdAt: Temporal.Instant;
  /** Vérifiée à l'enregistrement contre les écritures concurrentes. */
  readonly revision: number;
  readonly updatedAt: Temporal.Instant;

  private constructor(properties: ShiftTemplateProperties) {
    this.id = properties.id;
    this.organizationId = properties.organizationId;
    this.siteId = properties.siteId;
    this.label = properties.label;
    this.start = properties.start;
    this.end = properties.end;
    this.break = properties.break;
    this.createdAt = properties.createdAt;
    this.revision = properties.revision;
    this.updatedAt = properties.updatedAt;
  }

  /** Construit un créneau type valide, nouveau ou relu en base. */
  static create(properties: ShiftTemplateProperties): ShiftTemplate {
    if (properties.label.trim() === '') {
      throw new BlankShiftTemplateLabelError();
    }
    ensureValidShiftHours(properties);
    return new ShiftTemplate(properties);
  }

  /**
   * Le même créneau, redéfini et revalidé, à la révision suivante. La révision avance même si
   * rien ne change : chaque écriture acceptée en produit une nouvelle.
   */
  redefine(definition: ShiftTemplateDefinition, updatedAt: Temporal.Instant): ShiftTemplate {
    return ShiftTemplate.create({
      id: this.id,
      organizationId: this.organizationId,
      siteId: this.siteId,
      ...definition,
      createdAt: this.createdAt,
      revision: this.revision + 1,
      updatedAt,
    });
  }

  /** Vrai si le créneau finit le lendemain de son début (nuit 22 h–6 h). */
  get crossesMidnight(): boolean {
    return Temporal.PlainTime.compare(this.end, this.start) < 0;
  }

  /**
   * Durées du créneau qui commence le jour `date`, dans le fuseau du site.
   * - Chaque heure locale désigne le premier instant où l'horloge l'affiche, ou l'instant du saut
   *   si elle est sautée (`instantOfLocalTime`). La fin ne précède donc jamais le début.
   * - La pause dure son nombre de minutes en temps réel, à partir de son heure de début. Seule sa
   *   partie comprise dans le créneau est retranchée.
   * La nuit 22 h–6 h dure ainsi 9 h au passage à l'heure d'hiver, et 7 h au passage à l'heure d'été.
   */
  durationsOn(date: Temporal.PlainDate, timeZone: TimeZone): ShiftDurations {
    const shift: InstantInterval = {
      start: this.instantOn(date, this.start, timeZone),
      end: this.instantOn(date, this.end, timeZone),
    };
    const breakStart = this.instantOn(date, this.break.start, timeZone);
    const shiftBreak: InstantInterval = {
      start: breakStart,
      end: breakStart.add({ minutes: this.break.durationMinutes }),
    };

    const amplitudeMinutes = minutesBetween(shift.start, shift.end);
    const breakMinutes = overlapMinutes(shiftBreak, shift);
    const breakWithinShift = intersectionOf(shiftBreak, shift);

    return {
      startsAt: shift.start,
      endsAt: shift.end,
      amplitudeMinutes,
      breakMinutes,
      effectiveMinutes: amplitudeMinutes - breakMinutes,
      breakStartsAt: breakWithinShift.start,
      breakEndsAt: breakWithinShift.end,
    };
  }

  /**
   * Instant d'une heure du créneau qui commence le jour `startDate`. Une heure plus tôt que le
   * début tombe le lendemain : la fin d'une nuit, ou une pause après minuit.
   */
  private instantOn(
    startDate: Temporal.PlainDate,
    time: Temporal.PlainTime,
    timeZone: TimeZone,
  ): Temporal.Instant {
    let date = startDate;
    if (Temporal.PlainTime.compare(time, this.start) < 0) {
      date = startDate.add({ days: 1 });
    }
    return instantOfLocalTime(date.toPlainDateTime(time), timeZone.id);
  }
}

/**
 * Vérifie des heures avant de créer un créneau : l'import d'un scénario (US-096) les contrôle ainsi
 * avec les mêmes règles, sans rien enregistrer.
 */
export function ensureValidShiftHours(hours: ShiftHours): void {
  assertWholeMinutes(hours);

  const lengthMinutes = wallClockMinutesBetween(hours.start, hours.end);
  if (lengthMinutes === 0) {
    throw new EmptyShiftError();
  }
  if (!breakFits(hours.break, hours.start, lengthMinutes)) {
    throw new BreakOutsideShiftError();
  }
}

/** Vrai si la pause commence et finit pendant le créneau, en heure d'horloge murale. */
function breakFits(
  shiftBreak: ShiftBreak,
  shiftStart: Temporal.PlainTime,
  shiftLengthMinutes: number,
): boolean {
  const breakOffsetMinutes = wallClockMinutesBetween(shiftStart, shiftBreak.start);
  const breakEndOffsetMinutes = breakOffsetMinutes + shiftBreak.durationMinutes;
  return breakEndOffsetMinutes <= shiftLengthMinutes;
}

/**
 * Les heures sont enregistrées à la minute. Des secondes viendraient d'une erreur de programmation
 * (le contrat n'en accepte pas) : on refuse plutôt que de les perdre en silence.
 */
function assertWholeMinutes(hours: ShiftHours): void {
  const times = [hours.start, hours.end, hours.break.start];
  for (const time of times) {
    if (!isWholeMinute(time)) {
      throw new RangeError(`Heure de créneau à la minute attendue, reçu ${time.toString()}.`);
    }
  }
}
