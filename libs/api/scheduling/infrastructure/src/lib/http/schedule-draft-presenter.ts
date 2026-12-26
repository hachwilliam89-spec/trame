import type { AdjustedSchedule } from '@trame/api/scheduling/application';
import type { ScheduleDraftV1 } from '@trame/shared/contracts';

export function toScheduleDraftV1(adjusted: AdjustedSchedule): ScheduleDraftV1 {
  return {
    generationId: adjusted.generationId,
    version: adjusted.version,
    schedule: adjusted.schedule,
    adjustments: [...adjusted.adjustments],
    violations: [...adjusted.violations],
    canUndo: adjusted.canUndo,
    canRedo: adjusted.canRedo,
    updatedAt: adjusted.updatedAt?.toString() ?? null,
  };
}
