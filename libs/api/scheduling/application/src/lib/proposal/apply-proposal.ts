import { applied } from '@trame/api/scheduling/domain';
import type { Clock } from '@trame/platform/clock';
import type { AdjustSchedule } from '../draft/adjust-schedule';
import type { AdjustedSchedule } from '../draft/adjusted-schedule';
import type { AdjustmentProposals } from './adjustment-proposals';
import { ProposalNotFoundError, ProposalOutdatedError } from './proposal.errors';
import type { ReviewProposals } from './review-proposals';

export interface ApplyProposalCommand {
  organizationId: string;
  proposalId: string;
  /** Version du brouillon que la personne a sous les yeux. */
  expectedVersion: number;
}

/**
 * Applique une proposition, à la demande d'une personne : elle devient un ajustement à la main, que
 * le moteur vérifie de nouveau et qui s'annule comme les autres.
 */
export class ApplyProposal {
  constructor(
    private readonly proposals: AdjustmentProposals,
    private readonly review: ReviewProposals,
    private readonly adjustSchedule: AdjustSchedule,
    private readonly clock: Clock,
  ) {}

  async execute(command: ApplyProposalCommand): Promise<AdjustedSchedule> {
    const { organizationId, proposalId, expectedVersion } = command;
    const asked = await this.proposals.find(organizationId, proposalId);
    if (asked === undefined) {
      throw new ProposalNotFoundError();
    }
    const open = await this.review.execute(asked);
    const proposal = open.find((reviewed) => reviewed.proposal.id === proposalId)?.proposal;
    if (proposal?.status !== 'PENDING') {
      throw new ProposalOutdatedError();
    }
    const adjusted = await this.adjustSchedule.execute({
      organizationId,
      generationId: proposal.generationId,
      expectedVersion,
      adjustment: proposal.adjustment,
    });
    await this.proposals.save(applied(proposal, this.clock.now()));
    return adjusted;
  }
}
