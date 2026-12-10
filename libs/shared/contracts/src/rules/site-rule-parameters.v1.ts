import { z } from 'zod';

/** Règles dont un site règle la valeur (US-094, première tranche d'US-040). */
export const adjustableRuleIdV1 = z.enum([
  'REPOS_QUOTIDIEN_MIN',
  'DUREE_QUOTIDIENNE_MAX',
  'DUREE_HEBDOMADAIRE_MAX',
]);

export type AdjustableRuleIdV1 = z.infer<typeof adjustableRuleIdV1>;

const MINUTES_PER_WEEK = 10080;
const minutes = z.int().min(0).max(MINUTES_PER_WEEK);

/** Une règle réglable : sa valeur, ses bornes et la limite légale qu'elle ne dépasse jamais. */
const adjustableRuleV1 = z.object({
  id: adjustableRuleIdV1,
  label: z.string(),
  minutes,
  minimumMinutes: minutes,
  maximumMinutes: minutes,
  legalLimitMinutes: minutes,
  /** `MINIMUM` : la loi impose au moins cette durée ; `MAXIMUM` : au plus. */
  legalLimitKind: z.enum(['MINIMUM', 'MAXIMUM']),
  legalReference: z.string(),
});

/** `GET /api/v1/sites/{siteId}/rule-parameters` : les règles réglables et les règles verrouillées. */
export const siteRuleParametersV1 = z.object({
  siteId: z.uuid(),
  rules: z.array(adjustableRuleV1),
  /** Règles appliquées sans valeur à régler, affichées en lecture seule. */
  lockedRules: z.array(z.string()),
  /** À renvoyer dans `expectedRevision`. 0 : le site applique les valeurs légales. */
  revision: z.int().min(0),
  /** `null` tant que le site applique les valeurs légales. */
  updatedAt: z.iso.datetime().nullable(),
});

export type SiteRuleParametersV1 = z.infer<typeof siteRuleParametersV1>;

/**
 * Corps de `PUT /api/v1/sites/{siteId}/rule-parameters` (US-094) : les trois valeurs, en minutes,
 * et la révision lue. Une valeur hors de ses bornes est refusée (400), avec la limite légale ; une
 * révision dépassée aussi (409). Une règle verrouillée ou inconnue n'est pas acceptée.
 */
export const defineSiteRuleParametersRequestV1 = z.strictObject({
  expectedRevision: z.int().min(0),
  values: z.strictObject({
    REPOS_QUOTIDIEN_MIN: minutes,
    DUREE_QUOTIDIENNE_MAX: minutes,
    DUREE_HEBDOMADAIRE_MAX: minutes,
  }),
});

export type DefineSiteRuleParametersRequestV1 = z.infer<typeof defineSiteRuleParametersRequestV1>;
