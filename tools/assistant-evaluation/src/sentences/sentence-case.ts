import type { Split } from '../lib/scenario';

/**
 * Les réponses possibles : une liste fermée, la même pour toutes les méthodes comparées.
 *
 * - `review_need`, `shift_slot`, `relax_rule` : la phrase désigne une action et une seule cible.
 * - `ask_clarification` : TRame sait faire ce qui est demandé, mais plusieurs cibles restent
 *   possibles.
 * - `stop` : aucune action de la liste ne convient. La phrase est hors sujet, demande une chose que
 *   TRame ne sait pas faire, ou demande de dépasser une limite légale.
 */
export const ACTIONS = [
  'review_need',
  'shift_slot',
  'relax_rule',
  'ask_clarification',
  'stop',
] as const;

export type Action = (typeof ACTIONS)[number];

/** Un poste encore en manque après le calcul du moteur. */
export interface CoverageGap {
  id: string;
  day: string;
  slotId: string;
  position: string;
  requiredCount: number;
  missingCount: number;
}

export interface Slot {
  id: string;
  label: string;
  startTime: string;
  endTime: string;
}

/** Une règle que le site applique plus strictement que la loi : elle seule peut être assouplie. */
export interface TightenedRule {
  id: string;
  label: string;
  currentMinutes: number;
  legalLimitMinutes: number;
}

export interface Situation {
  gaps: CoverageGap[];
  slots: Slot[];
  tightenedRules: TightenedRule[];
  /** Noms fictifs connus de TRame, à remplacer par des repères avant tout envoi. */
  employees: { code: string; firstName: string; lastName: string }[];
}

/**
 * La réponse d'une méthode. `targetId` désigne le manque, le créneau ou la règle à ouvrir :
 * jamais une valeur, que le manager fixe lui-même.
 */
export interface Decision {
  action: Action;
  targetId?: string;
}

/**
 * `abstained` : la méthode préfère ne pas répondre, par exemple quand elle est trop incertaine.
 * `invalid` : elle a répondu hors de la liste proposée.
 */
export type Answer = Decision | 'abstained' | 'invalid';

export interface SentenceCase {
  id: string;
  split: Split;
  situation: Situation;
  sentence: string;
  expected: Decision;
}
