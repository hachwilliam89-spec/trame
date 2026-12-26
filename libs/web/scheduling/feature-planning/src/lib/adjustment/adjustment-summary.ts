import type {
  AdjustmentViolationV1,
  ScheduleDraftV1,
  ScheduleGenerationV1,
} from '@trame/shared/contracts/scheduling';
import { durationLabel } from '../calendar';
import type { PlanningFacts } from '../planning-facts';
import { hoursToCompleteText } from './adjustment-text';

/** Ce que la page dit d'un planning ajusté à la main. */
export interface AdjustmentSummary {
  /** `Ajusté à la main · 2 ajustements`. */
  label: string;
  /** Vrai s'il reste des heures à compléter. */
  isIncomplete: boolean;
  message: string;
}

export function adjustmentSummary(
  draft: ScheduleDraftV1,
  generation: ScheduleGenerationV1,
  facts: PlanningFacts,
): AdjustmentSummary | undefined {
  if (draft.adjustments.length === 0) return undefined;
  const toComplete = draft.violations.map((violation) => hoursToCompleteText(violation, facts));
  const isIncomplete = toComplete.length > 0;
  return {
    label: `Ajusté à la main · ${adjustmentCount(draft.adjustments.length)}`,
    isIncomplete,
    message: isIncomplete
      ? `Planning ajusté à la main. À compléter : ${toComplete.join(' ; ')}.`
      : `Planning ajusté à la main. ${respectedRules(generation)}`,
  };
}

export function adjustmentCount(count: number): string {
  return `${count} ajustement${count > 1 ? 's' : ''}`;
}

/** Les heures qui manquent à chaque salarié pour atteindre le minimum que le moteur a jugé. */
export function hoursToCompleteByEmployee(
  violations: readonly AdjustmentViolationV1[],
): Map<string, string> {
  const labels = new Map<string, string>();
  for (const { employeeId, measure } of violations) {
    if (measure === null) continue;
    const missing = durationLabel(measure.limitMinutes - measure.measuredMinutes);
    labels.set(employeeId, `${missing} à compléter`);
  }
  return labels;
}

function respectedRules(generation: ScheduleGenerationV1): string {
  const count = generation.outcome?.checkedRules.length ?? 0;
  return count === 1
    ? 'La règle du moteur est respectée.'
    : `Les ${count} règles du moteur sont respectées.`;
}
