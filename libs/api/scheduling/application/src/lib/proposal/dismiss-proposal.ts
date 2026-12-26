import { dismissed } from '@trame/api/scheduling/domain';
import type { Clock } from '@trame/platform/clock';
import type { AdjustmentProposals } from './adjustment-proposals';
import { ProposalNotFoundError } from './proposal.errors';

export interface DismissProposalCommand {
  organizationId: string;
  proposalId: string;
}

/** Refuse une proposition, ou retire de l'écran une proposition dépassée. Répétée, sans effet. */
export class DismissProposal {
  constructor(
    private readonly proposals: AdjustmentProposals,
    private readonly clock: Clock,
  ) {}

  async execute({ organizationId, proposalId }: DismissProposalCommand): Promise<void> {
    const proposal = await this.proposals.find(organizationId, proposalId);
    if (proposal === undefined) {
      throw new ProposalNotFoundError();
    }
    await this.proposals.save(dismissed(proposal, this.clock.now()));
  }
}
