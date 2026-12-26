import { hasAdjustments, type ScheduleGeneration } from '@trame/api/scheduling/domain';
import type { ScheduleGenerations } from '../generation/schedule-generations';
import type {
  StartScheduleGeneration,
  StartScheduleGenerationCommand,
} from '../generation/start-schedule-generation';
import { AdjustmentsWouldBeLostError } from './draft.errors';
import type { ScheduleDrafts } from './schedule-drafts';

export interface RecalculateScheduleCommand extends StartScheduleGenerationCommand {
  /** Le manager a confirmé l'abandon de ses ajustements. */
  abandonAdjustments: boolean;
}

/**
 * Lance le calcul demandé par un manager, sans abandonner ses ajustements en silence (US-073). Le
 * brouillon n'est pas effacé : si le calcul échoue, l'ancien planning et ses ajustements restent.
 */
export class RecalculateSchedule {
  constructor(
    private readonly startGeneration: StartScheduleGeneration,
    private readonly generations: ScheduleGenerations,
    private readonly drafts: ScheduleDrafts,
  ) {}

  async execute(command: RecalculateScheduleCommand): Promise<ScheduleGeneration> {
    if (!command.abandonAdjustments && (await this.wouldLoseAdjustments(command))) {
      throw new AdjustmentsWouldBeLostError();
    }
    return this.startGeneration.execute(command);
  }

  private async wouldLoseAdjustments(command: RecalculateScheduleCommand): Promise<boolean> {
    const { organizationId, siteId, weekStartsOn, key } = command;
    // Une demande rejouée rend son calcul, déjà lancé : elle n'abandonne rien de plus.
    if ((await this.generations.findByKey(organizationId, key)) !== undefined) {
      return false;
    }
    const { latestSchedule } = await this.generations.latestOfWeek(
      organizationId,
      siteId,
      weekStartsOn,
    );
    if (latestSchedule === undefined) {
      return false;
    }
    const draft = await this.drafts.find(organizationId, latestSchedule.id);
    return draft !== undefined && hasAdjustments(draft);
  }
}
