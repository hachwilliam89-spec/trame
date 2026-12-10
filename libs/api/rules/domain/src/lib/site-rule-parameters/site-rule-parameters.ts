import { ADJUSTABLE_RULES, type AdjustableRule, type AdjustableRuleId } from './adjustable-rules';
import { RuleValueOutOfBoundsError } from './site-rule-parameters.errors';

/** Une valeur en minutes pour chaque règle réglable. */
export type RuleValues = Readonly<Record<AdjustableRuleId, number>>;

export interface SiteRuleParametersProperties {
  organizationId: string;
  siteId: string;
  values: RuleValues;
  /** Numéro de la définition : 0 tant que le site garde les valeurs légales, puis +1 à chaque. */
  revision: number;
  /** Absents tant que le site garde les valeurs légales. */
  updatedAt: Temporal.Instant | undefined;
  /** Identifiant de l'utilisateur qui a défini ces valeurs, jamais son nom. */
  updatedBy: string | undefined;
}

/**
 * Valeurs des règles réglables d'un site (US-094, première tranche d'US-040). Sans définition,
 * le site applique les valeurs légales. Chaque valeur reste dans les bornes de sa règle : jamais
 * plus permissive que la loi.
 */
export class SiteRuleParameters {
  readonly organizationId: string;
  readonly siteId: string;
  readonly values: RuleValues;
  readonly revision: number;
  readonly updatedAt: Temporal.Instant | undefined;
  readonly updatedBy: string | undefined;

  private constructor(properties: SiteRuleParametersProperties) {
    this.organizationId = properties.organizationId;
    this.siteId = properties.siteId;
    this.values = Object.freeze({ ...properties.values });
    this.revision = properties.revision;
    this.updatedAt = properties.updatedAt;
    this.updatedBy = properties.updatedBy;
  }

  /** Construit des paramètres valides, nouveaux ou relus en base. */
  static create(properties: SiteRuleParametersProperties): SiteRuleParameters {
    for (const rule of ADJUSTABLE_RULES) {
      ensureWithinBounds(rule, properties.values[rule.id]);
    }
    return new SiteRuleParameters(properties);
  }

  /** Les valeurs légales, pour un site qui n'a encore rien défini. */
  static legalDefaults(organizationId: string, siteId: string): SiteRuleParameters {
    return SiteRuleParameters.create({
      organizationId,
      siteId,
      values: {
        REPOS_QUOTIDIEN_MIN: legalLimitOf('REPOS_QUOTIDIEN_MIN'),
        DUREE_QUOTIDIENNE_MAX: legalLimitOf('DUREE_QUOTIDIENNE_MAX'),
        DUREE_HEBDOMADAIRE_MAX: legalLimitOf('DUREE_HEBDOMADAIRE_MAX'),
      },
      revision: 0,
      updatedAt: undefined,
      updatedBy: undefined,
    });
  }

  /** Les mêmes paramètres, redéfinis à la révision suivante, même si rien ne change. */
  redefine(values: RuleValues, updatedAt: Temporal.Instant, updatedBy: string): SiteRuleParameters {
    return SiteRuleParameters.create({
      organizationId: this.organizationId,
      siteId: this.siteId,
      values,
      revision: this.revision + 1,
      updatedAt,
      updatedBy,
    });
  }
}

function legalLimitOf(ruleId: AdjustableRuleId): number {
  const rule = ADJUSTABLE_RULES.find((adjustable) => adjustable.id === ruleId);
  if (rule === undefined) {
    throw new RangeError(`Règle réglable inconnue : ${ruleId}.`);
  }
  return rule.legalLimitMinutes;
}

function ensureWithinBounds(rule: AdjustableRule, minutes: number): void {
  const isWholeMinutes = Number.isInteger(minutes);
  const isWithinBounds = minutes >= rule.minimumMinutes && minutes <= rule.maximumMinutes;
  if (!isWholeMinutes || !isWithinBounds) {
    throw new RuleValueOutOfBoundsError(rule);
  }
}
