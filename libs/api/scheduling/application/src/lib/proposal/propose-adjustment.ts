import {
  type AdjustmentProposal,
  assignmentsTouchedBy,
  isSameAdjustment,
  MAX_PENDING_PROPOSALS,
} from '@trame/api/scheduling/domain';
import type { Clock } from '@trame/platform/clock';
import type { IdGenerator } from '@trame/platform/ids';
import type { AdjustmentCheckV1, ScheduleAdjustmentV1 } from '@trame/shared/contracts';
import type { AdjustmentChecker } from '../adjustment/adjustment-checker';
import { NoScheduleToAdjustError } from '../adjustment/adjustment.errors';
import { ScenarioChangedError, ScheduleSupersededError } from '../draft/draft.errors';
import type {
  CurrentPlanning,
  CurrentPlanningVersion,
  GetCurrentPlanning,
} from '../draft/get-current-planning';
import type { AdjustmentProposals, ProposalWeek } from './adjustment-proposals';
import { TooManyPendingProposalsError } from './proposal.errors';
import type { ReviewProposals } from './review-proposals';

export interface ProposeAdjustmentCommand extends ProposalWeek {
  /** Génération du planning que l'assistant a lu. */
  generationId: string;
  adjustment: ScheduleAdjustmentV1;
}

export interface ProposedAdjustment {
  readonly check: AdjustmentCheckV1;
  /** Absente si une règle refuse l'ajustement : rien n'est alors enregistré. */
  readonly proposal: AdjustmentProposal | undefined;
}

export interface ProposeAdjustmentPorts {
  proposals: AdjustmentProposals;
  checker: AdjustmentChecker;
  clock: Clock;
  ids: IdGenerator;
}

/** Soumet un ajustement au choix d'une personne, s'il passe les règles. Le planning ne change pas. */
export class ProposeAdjustment {
  constructor(
    private readonly ports: ProposeAdjustmentPorts,
    private readonly getCurrentPlanning: GetCurrentPlanning,
    private readonly review: ReviewProposals,
  ) {}

  async execute(command: ProposeAdjustmentCommand): Promise<ProposedAdjustment> {
    const { adjustment, generationId } = command;
    const planning = adjustablePlanning(
      await this.getCurrentPlanning.execute(command),
      generationId,
    );
    const check = await this.judge(planning, adjustment);
    if (!check.accepted) {
      return { check, proposal: undefined };
    }
    // Remet d'abord les états à jour : une proposition dépassée ne prend plus de place.
    const open = await this.review.execute(command);
    const repeated = open.find(
      ({ proposal }) =>
        proposal.status === 'PENDING' && isSameAdjustment(proposal.adjustment, adjustment),
    );
    if (repeated !== undefined) {
      return { check, proposal: repeated.proposal };
    }
    return { check, proposal: await this.add(command, planning) };
  }

  private async add(
    { organizationId, siteId, weekStartsOn, generationId, adjustment }: ProposeAdjustmentCommand,
    { adjusted }: CurrentPlanningVersion,
  ): Promise<AdjustmentProposal> {
    const { proposals, clock, ids } = this.ports;
    const proposal: AdjustmentProposal = {
      id: ids.next(),
      organizationId,
      siteId,
      weekStartsOn,
      generationId,
      adjustment,
      startingAssignments: assignmentsTouchedBy(adjustment, adjusted.schedule.assignments),
      status: 'PENDING',
      createdAt: clock.now(),
      closedAt: undefined,
    };
    if (!(await proposals.add(proposal, MAX_PENDING_PROPOSALS))) {
      throw new TooManyPendingProposalsError();
    }
    return proposal;
  }

  private async judge(
    { generation, adjusted }: CurrentPlanningVersion,
    adjustment: ScheduleAdjustmentV1,
  ): Promise<AdjustmentCheckV1> {
    const { checks } = await this.ports.checker.check({
      problem: generation.problem,
      assignments: adjusted.schedule.assignments,
      adjustments: [adjustment],
    });
    const [check] = checks;
    if (check === undefined) {
      throw new Error('Le moteur n’a pas rendu de verdict pour cette proposition.');
    }
    return check;
  }
}

/** Mêmes refus qu'un ajustement à la main : proposer l'impossible ferait perdre un choix. */
function adjustablePlanning(
  { planning, latestAttempt }: CurrentPlanning,
  generationId: string,
): CurrentPlanningVersion {
  if (planning === undefined) {
    throw new NoScheduleToAdjustError();
  }
  const isCalculating = latestAttempt?.status === 'QUEUED' || latestAttempt?.status === 'RUNNING';
  if (isCalculating || planning.generation.id !== generationId) {
    throw new ScheduleSupersededError();
  }
  if (planning.hasScenarioChanged) {
    throw new ScenarioChangedError();
  }
  return planning;
}
