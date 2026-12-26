import {
  composeSchedulingProblem,
  draftSchedule,
  isSameScenario,
  recordAdjustment,
  type ScheduleGeneration,
} from '@trame/api/scheduling/domain';
import type { Clock } from '@trame/platform/clock';
import type { AdjustmentCheckV1, ScheduleAdjustmentV1 } from '@trame/shared/contracts';
import type { AdjustmentChecker } from '../adjustment/adjustment-checker';
import type { ScheduleGenerations } from '../generation/schedule-generations';
import type { WeekPlanningSource } from '../generation/week-planning-source';
import {
  type AdjustedSchedule,
  type GenerationWithDraft,
  readDraft,
  toAdjustedSchedule,
} from './adjusted-schedule';
import {
  AdjustmentRefusedError,
  ScenarioChangedError,
  ScheduleDraftChangedError,
  ScheduleSupersededError,
} from './draft.errors';
import type { ScheduleDrafts } from './schedule-drafts';

export interface AdjustScheduleCommand {
  organizationId: string;
  generationId: string;
  /** Version du brouillon que le manager a sous les yeux. */
  expectedVersion: number;
  adjustment: ScheduleAdjustmentV1;
}

/** Enregistre un ajustement à la main, une fois accepté par la PE du moteur (US-073). */
export class AdjustSchedule {
  constructor(
    private readonly generations: ScheduleGenerations,
    private readonly drafts: ScheduleDrafts,
    private readonly planning: WeekPlanningSource,
    private readonly checker: AdjustmentChecker,
    private readonly clock: Clock,
  ) {}

  async execute(command: AdjustScheduleCommand): Promise<AdjustedSchedule> {
    const { generation, draft } = await readDraft(this.generations, this.drafts, command);
    if (draft.version !== command.expectedVersion) {
      throw new ScheduleDraftChangedError(draft.version);
    }
    await this.ensureLatestSchedule(generation);
    await this.ensureScenarioUnchanged(generation);
    const check = await this.judge({ generation, draft }, command.adjustment);
    const { violations } = check;
    const adjusted = recordAdjustment(draft, command.adjustment, violations, this.clock.now());
    await this.drafts.save(adjusted);
    return toAdjustedSchedule({ generation, draft: adjusted });
  }

  /** Un ajustement sur un planning remplacé, ou sur le point de l'être, serait perdu en silence. */
  private async ensureLatestSchedule(generation: ScheduleGeneration): Promise<void> {
    const { latestAttempt, latestSchedule } = await this.generations.latestOfWeek(
      generation.organizationId,
      generation.siteId,
      generation.weekStartsOn,
    );
    const isCalculating = latestAttempt?.status === 'QUEUED' || latestAttempt?.status === 'RUNNING';
    if (isCalculating || latestSchedule?.id !== generation.id) {
      throw new ScheduleSupersededError();
    }
  }

  private async ensureScenarioUnchanged(generation: ScheduleGeneration): Promise<void> {
    const planning = await this.planning.read(
      generation.organizationId,
      generation.siteId,
      generation.weekStartsOn,
    );
    if (planning === undefined || planning.shifts.length === 0) {
      throw new ScenarioChangedError();
    }
    const { problem } = composeSchedulingProblem(planning);
    if (!isSameScenario(generation.problem, problem)) {
      throw new ScenarioChangedError();
    }
  }

  private async judge(
    { generation, draft }: GenerationWithDraft,
    adjustment: ScheduleAdjustmentV1,
  ): Promise<AdjustmentCheckV1> {
    const { checks } = await this.checker.check({
      problem: generation.problem,
      assignments: draftSchedule(generation, draft).assignments,
      adjustments: [adjustment],
    });
    const [check] = checks;
    if (check === undefined) {
      throw new Error('Le moteur n’a pas rendu de verdict pour cet ajustement.');
    }
    if (!check.accepted) {
      throw new AdjustmentRefusedError(check);
    }
    return check;
  }
}
