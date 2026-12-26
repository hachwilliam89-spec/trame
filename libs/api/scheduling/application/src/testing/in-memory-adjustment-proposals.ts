import type { AdjustmentProposal } from '@trame/api/scheduling/domain';
import type { AdjustmentProposals, ProposalWeek } from '../lib/proposal/adjustment-proposals';

export class InMemoryAdjustmentProposals implements AdjustmentProposals {
  private readonly proposals = new Map<string, AdjustmentProposal>();

  async find(organizationId: string, proposalId: string): Promise<AdjustmentProposal | undefined> {
    const proposal = this.proposals.get(proposalId);
    return proposal?.organizationId === organizationId ? proposal : undefined;
  }

  async listOpen(week: ProposalWeek): Promise<AdjustmentProposal[]> {
    return this.ofWeek(week).filter(({ closedAt }) => closedAt === undefined);
  }

  async listRecent(week: ProposalWeek, limit: number): Promise<AdjustmentProposal[]> {
    return this.ofWeek(week).reverse().slice(0, limit);
  }

  async add(proposal: AdjustmentProposal, maxPending: number): Promise<boolean> {
    const pending = this.ofWeek(proposal).filter(({ status }) => status === 'PENDING');
    if (pending.length >= maxPending) {
      return false;
    }
    this.proposals.set(proposal.id, proposal);
    return true;
  }

  async save(proposal: AdjustmentProposal): Promise<void> {
    if (this.proposals.get(proposal.id)?.closedAt === undefined) {
      this.proposals.set(proposal.id, proposal);
    }
  }

  /** Dans l'ordre d'ajout. */
  private ofWeek({ organizationId, siteId, weekStartsOn }: ProposalWeek): AdjustmentProposal[] {
    return [...this.proposals.values()].filter(
      (proposal) =>
        proposal.organizationId === organizationId &&
        proposal.siteId === siteId &&
        proposal.weekStartsOn.equals(weekStartsOn),
    );
  }
}
