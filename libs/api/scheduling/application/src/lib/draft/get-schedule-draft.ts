import type { ScheduleGenerations } from '../generation/schedule-generations';
import { type AdjustedSchedule, readDraft, toAdjustedSchedule } from './adjusted-schedule';
import type { ScheduleDrafts } from './schedule-drafts';

export interface GetScheduleDraftQuery {
  organizationId: string;
  generationId: string;
}

/** Retrouve les ajustements d'un planning, après un rechargement de la page par exemple. */
export class GetScheduleDraft {
  constructor(
    private readonly generations: ScheduleGenerations,
    private readonly drafts: ScheduleDrafts,
  ) {}

  async execute(query: GetScheduleDraftQuery): Promise<AdjustedSchedule> {
    return toAdjustedSchedule(await readDraft(this.generations, this.drafts, query));
  }
}
