import {
  composeSchedulingProblem,
  isSameScenario,
  type ScheduleGeneration,
} from '@trame/api/scheduling/domain';
import type { ScheduleGenerations } from '../generation/schedule-generations';
import type { WeekPlanningSource } from '../generation/week-planning-source';
import { type AdjustedSchedule, readDraft, toAdjustedSchedule } from './adjusted-schedule';
import type { ScheduleDrafts } from './schedule-drafts';

export interface GetCurrentPlanningQuery {
  organizationId: string;
  siteId: string;
  /** Lundi de la semaine. */
  weekStartsOn: Temporal.PlainDate;
}

/** Le planning affiché : le dernier calcul exploitable et ses ajustements à la main. */
export interface CurrentPlanningVersion {
  readonly generation: ScheduleGeneration;
  readonly adjusted: AdjustedSchedule;
  /** Les données de la semaine ne sont plus celles de ce calcul. */
  readonly hasScenarioChanged: boolean;
}

export interface CurrentPlanning {
  /** Dernier calcul lancé, quel que soit son état. */
  readonly latestAttempt: ScheduleGeneration | undefined;
  readonly planning: CurrentPlanningVersion | undefined;
}

/**
 * Le planning d'une semaine tel que le manager le voit, et s'il est encore à jour. Use case public,
 * lu par l'assistant du visiteur (ADR-0046) : il n'enregistre rien. Il ne vérifie pas le site,
 * l'appelant le connaît déjà, et la lecture reste limitée à l'organisation.
 */
export class GetCurrentPlanning {
  constructor(
    private readonly generations: ScheduleGenerations,
    private readonly drafts: ScheduleDrafts,
    private readonly source: WeekPlanningSource,
  ) {}

  async execute(query: GetCurrentPlanningQuery): Promise<CurrentPlanning> {
    const { organizationId, siteId, weekStartsOn } = query;
    const { latestAttempt, latestSchedule } = await this.generations.latestOfWeek(
      organizationId,
      siteId,
      weekStartsOn,
    );
    if (latestSchedule === undefined) {
      return { latestAttempt, planning: undefined };
    }
    const target = { organizationId, generationId: latestSchedule.id };
    const adjusted = toAdjustedSchedule(await readDraft(this.generations, this.drafts, target));
    const hasScenarioChanged = await this.hasScenarioChanged(latestSchedule);
    return {
      latestAttempt,
      planning: { generation: latestSchedule, adjusted, hasScenarioChanged },
    };
  }

  private async hasScenarioChanged(generation: ScheduleGeneration): Promise<boolean> {
    const { organizationId, siteId, weekStartsOn } = generation;
    const current = await this.source.preview(organizationId, siteId, weekStartsOn);
    if (current === undefined || current.shifts.length === 0) {
      return true;
    }
    return !isSameScenario(generation.problem, composeSchedulingProblem(current).problem);
  }
}
