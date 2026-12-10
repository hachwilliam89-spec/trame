/** Règles dont le site règle la valeur (US-094, première tranche d'US-040). */
export type AdjustableRuleId =
  'REPOS_QUOTIDIEN_MIN' | 'DUREE_QUOTIDIENNE_MAX' | 'DUREE_HEBDOMADAIRE_MAX';

/**
 * Une règle réglable : sa limite légale (cadrage §6) et les bornes acceptées. Une valeur ne peut
 * être que plus stricte que la loi ; l'autre borne limite la démonstration à des valeurs où le
 * moteur trouve encore un planning (décision du 30 novembre 2026, #127).
 */
export interface AdjustableRule {
  readonly id: AdjustableRuleId;
  readonly label: string;
  readonly legalLimitMinutes: number;
  /** `MINIMUM` : la loi impose au moins cette durée ; `MAXIMUM` : au plus. */
  readonly legalLimitKind: 'MINIMUM' | 'MAXIMUM';
  readonly legalReference: string;
  readonly minimumMinutes: number;
  readonly maximumMinutes: number;
}

const HOUR = 60;

export const ADJUSTABLE_RULES: readonly AdjustableRule[] = [
  {
    id: 'REPOS_QUOTIDIEN_MIN',
    label: 'Repos quotidien',
    legalLimitMinutes: 11 * HOUR,
    legalLimitKind: 'MINIMUM',
    legalReference: 'C. trav. art. L3131-1',
    minimumMinutes: 11 * HOUR,
    maximumMinutes: 13 * HOUR,
  },
  {
    id: 'DUREE_QUOTIDIENNE_MAX',
    label: 'Durée quotidienne maximale',
    legalLimitMinutes: 10 * HOUR,
    legalLimitKind: 'MAXIMUM',
    legalReference: 'C. trav. art. L3121-18',
    minimumMinutes: 7 * HOUR,
    maximumMinutes: 10 * HOUR,
  },
  {
    id: 'DUREE_HEBDOMADAIRE_MAX',
    label: 'Durée hebdomadaire maximale',
    legalLimitMinutes: 48 * HOUR,
    legalLimitKind: 'MAXIMUM',
    legalReference: 'C. trav. art. L3121-20',
    // Le plus grand minimum contractuel du jeu de démonstration : en dessous, aucun planning.
    minimumMinutes: 28 * HOUR,
    maximumMinutes: 48 * HOUR,
  },
];

/** Règles appliquées sans valeur à régler : affichées, jamais modifiables. */
export const LOCKED_RULE_IDS = [
  'HABILITATION_REQUISE',
  'UN_SEUL_SHIFT',
  'VOLUME_CONTRACTUEL',
  'INDISPONIBILITE',
] as const;
