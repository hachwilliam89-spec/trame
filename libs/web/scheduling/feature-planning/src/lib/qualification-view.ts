import { shiftedWeek } from './calendar';

/** Une habilitation telle que le calcul l'a reçue : `expiresOn` est le dernier jour valide. */
export interface SnapshotQualification {
  skillId: string;
  expiresOn: string | null;
}

/** `valid` au-delà de la semaine, `expiring` pendant, `expired` avant son lundi. */
export type QualificationState = 'valid' | 'expiring' | 'expired';

export interface QualificationLabel {
  skillId: string;
  state: QualificationState;
  /** `CACES R489 catégorie 3 jusqu’au mer. 25 inclus` : le nom complet du catalogue. */
  label: string;
}

const WEEKDAYS = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'];

/**
 * Les habilitations d'un salarié, jugées par rapport à la semaine affichée et non à aujourd'hui :
 * la relecture d'une ancienne génération dit ce que le calcul savait alors.
 */
export function qualificationLabels(
  qualifications: readonly SnapshotQualification[],
  nameOf: (skillId: string) => string,
  weekStartsOn: string,
): QualificationLabel[] {
  const nextMonday = shiftedWeek(weekStartsOn, 1);
  return qualifications.map((qualification) => {
    const name = nameOf(qualification.skillId);
    const state = stateOf(qualification.expiresOn, weekStartsOn, nextMonday);
    return { skillId: qualification.skillId, state, label: labelOf(name, state, qualification) };
  });
}

function stateOf(
  expiresOn: string | null,
  weekStartsOn: string,
  nextMonday: string,
): QualificationState {
  if (expiresOn === null || expiresOn >= nextMonday) return 'valid';
  if (expiresOn < weekStartsOn) return 'expired';
  return 'expiring';
}

function labelOf(
  name: string,
  state: QualificationState,
  qualification: SnapshotQualification,
): string {
  if (state === 'expired') return `${name} expirée`;
  if (state === 'valid' || qualification.expiresOn === null) return name;
  return `${name} jusqu’au ${lastDayLabel(qualification.expiresOn)} inclus`;
}

/** `mer. 25` : le jour civil, sans fuseau, comme `expiresOn` lui-même. */
function lastDayLabel(isoDate: string): string {
  const [year, month, day] = isoDate.split('-').map(Number);
  const weekday = new Date(Date.UTC(year ?? 0, (month ?? 1) - 1, day ?? 1)).getUTCDay();
  return `${WEEKDAYS[weekday] ?? ''} ${day ?? ''}`;
}
