import type { PlanningRuleLimits } from '@trame/api/scheduling/domain';
import type { SiteRuleParameters } from '@trame/api/rules/domain';

/** Les valeurs des règles d'un site, dans les termes de la génération. */
export function toRuleLimits({ values }: Pick<SiteRuleParameters, 'values'>): PlanningRuleLimits {
  return {
    minimumDailyRestMinutes: values.REPOS_QUOTIDIEN_MIN,
    maximumDailyMinutes: values.DUREE_QUOTIDIENNE_MAX,
    maximumWeeklyMinutes: values.DUREE_HEBDOMADAIRE_MAX,
  };
}
