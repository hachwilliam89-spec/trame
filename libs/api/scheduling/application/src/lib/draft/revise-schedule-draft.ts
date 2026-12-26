import {
  abandonAdjustments,
  redoAdjustment,
  type ScheduleDraft,
  undoAdjustment,
} from '@trame/api/scheduling/domain';
import type { Clock } from '@trame/platform/clock';
import type { ScheduleGenerations } from '../generation/schedule-generations';
import { type AdjustedSchedule, readDraft, toAdjustedSchedule } from './adjusted-schedule';
import { ScheduleDraftChangedError } from './draft.errors';
import type { ScheduleDrafts } from './schedule-drafts';

const REVISIONS = {
  UNDO: undoAdjustment,
  REDO: redoAdjustment,
  /** « Revenir au planning calculé ». */
  ABANDON: abandonAdjustments,
} satisfies Record<string, (draft: ScheduleDraft, now: Temporal.Instant) => ScheduleDraft>;

export type DraftRevision = keyof typeof REVISIONS;

export interface ReviseScheduleDraftCommand {
  organizationId: string;
  generationId: string;
  /** Version du brouillon que le manager a sous les yeux. */
  expectedVersion: number;
  revision: DraftRevision;
}

/**
 * Annule, rétablit ou abandonne des ajustements. Le moteur n'est pas consulté : chaque état atteint
 * a déjà été accepté, sur le même instantané.
 */
export class ReviseScheduleDraft {
  constructor(
    private readonly generations: ScheduleGenerations,
    private readonly drafts: ScheduleDrafts,
    private readonly clock: Clock,
  ) {}

  async execute(command: ReviseScheduleDraftCommand): Promise<AdjustedSchedule> {
    const { generation, draft } = await readDraft(this.generations, this.drafts, command);
    if (draft.version !== command.expectedVersion) {
      throw new ScheduleDraftChangedError(draft.version);
    }
    const revised = REVISIONS[command.revision](draft, this.clock.now());
    if (revised.version !== draft.version) {
      await this.drafts.save(revised);
    }
    return toAdjustedSchedule({ generation, draft: revised });
  }
}
