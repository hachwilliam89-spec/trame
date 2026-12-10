import {
  ADJUSTABLE_RULES,
  LOCKED_RULE_IDS,
  type SiteRuleParameters,
} from '@trame/api/rules/domain';
import type { SiteRuleParametersV1 } from '@trame/shared/contracts';

/** Conversion des paramètres du domaine vers le contrat de l'API. */
export function toSiteRuleParametersV1(parameters: SiteRuleParameters): SiteRuleParametersV1 {
  return {
    siteId: parameters.siteId,
    rules: ADJUSTABLE_RULES.map((rule) => ({
      id: rule.id,
      label: rule.label,
      minutes: parameters.values[rule.id],
      minimumMinutes: rule.minimumMinutes,
      maximumMinutes: rule.maximumMinutes,
      legalLimitMinutes: rule.legalLimitMinutes,
      legalLimitKind: rule.legalLimitKind,
      legalReference: rule.legalReference,
    })),
    lockedRules: [...LOCKED_RULE_IDS],
    revision: parameters.revision,
    updatedAt: parameters.updatedAt?.toString() ?? null,
  };
}
