import { durationLabel } from './calendar';
import type { SnapshotContract } from './absence-view';

/** Positions en pourcentage de l'échelle commune, prêtes pour le style de la bande. */
export interface HoursBand {
  /** Début de la bande : le minimum restant après absences. */
  startPercent: number;
  /** Jusqu'au maximum du contrat. */
  widthPercent: number;
  /** Les heures planifiées. */
  markerPercent: number;
  /** `Échelle de 0 à 48 h`. */
  scaleLabel: string;
}

/**
 * La bande d'heures d'un salarié sur une échelle commune à toute l'équipe : de zéro au maximum
 * hebdomadaire du calcul. Le minimum est celui que le moteur a jugé, absences retranchées.
 */
export function hoursBand(
  contract: SnapshotContract,
  plannedMinutes: number,
  scaleMinutes: number,
): HoursBand {
  const remainingMinimum = Math.max(0, contract.weeklyMinutesMin - (contract.absenceMinutes ?? 0));
  const start = percentOf(remainingMinimum, scaleMinutes);
  const end = percentOf(contract.weeklyMinutesMax, scaleMinutes);
  // Arrondir après la soustraction : deux bornes arrondies fausseraient la largeur au centième.
  return {
    startPercent: roundedPercent(start),
    widthPercent: roundedPercent(end - start),
    markerPercent: roundedPercent(percentOf(plannedMinutes, scaleMinutes)),
    scaleLabel: `Échelle de 0 à ${durationLabel(scaleMinutes)}`,
  };
}

/** Borné à l'échelle : un repère au-delà du maximum reste visible au bord. */
function percentOf(minutes: number, scaleMinutes: number): number {
  return Math.min(100, (minutes / scaleMinutes) * 100);
}

function roundedPercent(value: number): number {
  return Math.round(value * 100) / 100;
}
