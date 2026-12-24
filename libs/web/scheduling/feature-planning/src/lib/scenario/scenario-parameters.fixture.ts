import type { SiteRuleParametersV1 } from '@trame/shared/contracts/rules';

/** Les paramètres de démonstration, tels que l'API les rend pour un site aux valeurs légales. */
export const LEGAL_PARAMETERS: SiteRuleParametersV1 = {
  siteId: '0190f0a0-0000-7000-8000-000000000001',
  rules: [
    {
      id: 'REPOS_QUOTIDIEN_MIN',
      label: 'Repos quotidien',
      minutes: 660,
      minimumMinutes: 660,
      maximumMinutes: 780,
      legalLimitMinutes: 660,
      legalLimitKind: 'MINIMUM',
      legalReference: 'C. trav. art. L3131-1',
    },
    {
      id: 'DUREE_QUOTIDIENNE_MAX',
      label: 'Durée quotidienne maximale',
      minutes: 600,
      minimumMinutes: 420,
      maximumMinutes: 600,
      legalLimitMinutes: 600,
      legalLimitKind: 'MAXIMUM',
      legalReference: 'C. trav. art. L3121-18',
    },
    {
      id: 'DUREE_HEBDOMADAIRE_MAX',
      label: 'Durée hebdomadaire maximale',
      minutes: 2880,
      minimumMinutes: 1680,
      maximumMinutes: 2880,
      legalLimitMinutes: 2880,
      legalLimitKind: 'MAXIMUM',
      legalReference: 'C. trav. art. L3121-20',
    },
  ],
  lockedRules: ['HABILITATION_REQUISE', 'UN_SEUL_SHIFT', 'VOLUME_CONTRACTUEL', 'INDISPONIBILITE'],
  revision: 0,
  updatedAt: null,
};
