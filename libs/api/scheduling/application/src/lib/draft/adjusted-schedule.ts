import {
  appliedAdjustments,
  draftSchedule,
  draftViolations,
  hasAdjustments,
  hasAdjustmentsToRedo,
  openDraft,
  type Schedule,
  type ScheduleDraft,
  type ScheduleGeneration,
  scheduleOf,
} from '@trame/api/scheduling/domain';
import type { AdjustmentViolationV1, ScheduleAdjustmentV1 } from '@trame/shared/contracts';
import { NoScheduleToAdjustError } from '../adjustment/adjustment.errors';
import { ScheduleGenerationNotFoundError } from '../generation/generation.errors';
import type { ScheduleGenerations } from '../generation/schedule-generations';
import type { ScheduleDrafts } from './schedule-drafts';

/** Le planning tel que le manager le voit : le calcul, puis ses ajustements. */
export interface AdjustedSchedule {
  readonly generationId: string;
  /** Version à renvoyer avec la prochaine écriture. 0 : jamais ajusté. */
  readonly version: number;
  readonly schedule: Schedule;
  /** Ajustements appliqués, du plus ancien au plus récent. */
  readonly adjustments: readonly ScheduleAdjustmentV1[];
  /** Écarts que le brouillon tolère : des heures à compléter. */
  readonly violations: readonly AdjustmentViolationV1[];
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly updatedAt: Temporal.Instant | undefined;
}

export interface GenerationWithDraft {
  readonly generation: ScheduleGeneration;
  readonly draft: ScheduleDraft;
}

/** La génération de cette organisation et son brouillon, ouvert à la version 0 s'il est intact. */
export async function readDraft(
  generations: ScheduleGenerations,
  drafts: ScheduleDrafts,
  target: { organizationId: string; generationId: string },
): Promise<GenerationWithDraft> {
  const generation = await generations.findById(target.organizationId, target.generationId);
  if (generation === undefined) {
    throw new ScheduleGenerationNotFoundError();
  }
  if (scheduleOf(generation) === undefined) {
    throw new NoScheduleToAdjustError();
  }
  const draft = await drafts.find(target.organizationId, target.generationId);
  return { generation, draft: draft ?? openDraft(generation) };
}

export function toAdjustedSchedule({ generation, draft }: GenerationWithDraft): AdjustedSchedule {
  return {
    generationId: generation.id,
    version: draft.version,
    schedule: draftSchedule(generation, draft),
    adjustments: appliedAdjustments(draft).map(({ adjustment }) => adjustment),
    violations: draftViolations(draft),
    canUndo: hasAdjustments(draft),
    canRedo: hasAdjustmentsToRedo(draft),
    updatedAt: draft.updatedAt,
  };
}
