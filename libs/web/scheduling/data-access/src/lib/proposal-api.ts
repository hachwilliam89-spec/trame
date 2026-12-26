import {
  adjustmentProposalsV1,
  type AdjustmentProposalV1,
} from '@trame/shared/contracts/scheduling';
import { ApiClient } from './api-client';
import type { ProposalGateway } from './gateways';

/** Client HTTP des changements proposés par un assistant (#168). */
export class ProposalApi extends ApiClient implements ProposalGateway {
  async proposals(generationId: string, signal: AbortSignal): Promise<AdjustmentProposalV1[]> {
    const path = `/schedule-generations/${encodeURIComponent(generationId)}/proposals`;
    const response = await this.call(path, { signal });
    return adjustmentProposalsV1.parse(await response.json()).proposals;
  }

  async dismissProposal(proposalId: string, signal: AbortSignal): Promise<void> {
    const path = `/adjustment-proposals/${encodeURIComponent(proposalId)}/dismiss`;
    await this.call(path, { method: 'POST', signal });
  }
}
