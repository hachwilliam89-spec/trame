import type { SchedulingProblemV1, SchedulingRuleV1 } from '@trame/shared/contracts';
import type { GenerationWarning } from './schedule-generation';
import type { PlanningRuleLimits } from './week-planning';

/**
 * Les règles d'une génération, aux valeurs du site (US-094) : repos quotidien (C. trav. art.
 * L3131-1), durée quotidienne (art. L3121-18) et hebdomadaire (art. L3121-20). Les autres sont
 * verrouillées, et les indisponibilités viennent des absences (US-033).
 */
export function schedulingRulesFor(limits: PlanningRuleLimits): SchedulingRuleV1[] {
  return [
    { id: 'HABILITATION_REQUISE' },
    { id: 'UN_SEUL_SHIFT' },
    { id: 'REPOS_QUOTIDIEN_MIN', minimumMinutes: limits.minimumDailyRestMinutes },
    { id: 'DUREE_QUOTIDIENNE_MAX', maximumMinutes: limits.maximumDailyMinutes },
    { id: 'DUREE_HEBDOMADAIRE_MAX', maximumMinutes: limits.maximumWeeklyMinutes },
    { id: 'VOLUME_CONTRACTUEL' },
    { id: 'INDISPONIBILITE' },
  ];
}

/**
 * Les shifts plus longs, à eux seuls, que la durée quotidienne maximale. Ce n'est pas la règle,
 * que seul le moteur applique (AGENTS.md, règle 5) : un fait sur les données d'entrée, qui
 * explique d'avance pourquoi ces shifts resteront non couverts.
 */
export function shiftsLongerThanDailyMaximum(
  shifts: SchedulingProblemV1['shifts'],
  limits: PlanningRuleLimits,
): GenerationWarning[] {
  const warnings: GenerationWarning[] = [];
  for (const shift of shifts) {
    if (shift.effectiveMinutes > limits.maximumDailyMinutes) {
      warnings.push({
        code: 'SHIFT_LONGER_THAN_DAILY_MAXIMUM',
        shiftId: shift.id,
        effectiveMinutes: shift.effectiveMinutes,
        maximumMinutes: limits.maximumDailyMinutes,
      });
    }
  }
  return warnings;
}
