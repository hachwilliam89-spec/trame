import {
  adjustmentChecksV1,
  MAX_ADJUSTMENTS_PER_CHECK,
  scheduleDraftV1,
  type AdjustmentCheckV1,
  type AdjustScheduleRequestV1,
  type ApplyProposalRequestV1,
  type ReviseScheduleDraftRequestV1,
  type ScheduleAdjustmentV1,
  type ScheduleDraftV1,
} from '@trame/shared/contracts/scheduling';
import { ApiClient } from './api-client';
import type { AdjustmentGateway, DraftRevision } from './gateways';

/** Client HTTP du brouillon d'un planning et de la vérification de ses ajustements (US-072). */
export class AdjustmentApi extends ApiClient implements AdjustmentGateway {
  async draft(generationId: string, signal: AbortSignal): Promise<ScheduleDraftV1> {
    const response = await this.call(draftPath(generationId), { signal });
    return draftOf(generationId, await response.json());
  }

  async checkAdjustments(
    generationId: string,
    adjustments: readonly ScheduleAdjustmentV1[],
    signal: AbortSignal,
  ): Promise<AdjustmentCheckV1[]> {
    const path = `${generationPath(generationId)}/adjustment-checks`;
    const checks: AdjustmentCheckV1[] = [];
    for (let start = 0; start < adjustments.length; start += MAX_ADJUSTMENTS_PER_CHECK) {
      const batch = adjustments.slice(start, start + MAX_ADJUSTMENTS_PER_CHECK);
      const answer = await this.send('POST', path, { adjustments: batch }, signal);
      const judged = adjustmentChecksV1.parse(answer).checks;
      if (judged.length !== batch.length) throw new Error('Vérification incomplète');
      checks.push(...judged);
    }
    return checks;
  }

  async adjust(
    generationId: string,
    request: AdjustScheduleRequestV1,
    signal: AbortSignal,
  ): Promise<ScheduleDraftV1> {
    const path = `${draftPath(generationId)}/adjustments`;
    return draftOf(generationId, await this.send('POST', path, request, signal));
  }

  async reviseDraft(
    generationId: string,
    revision: DraftRevision,
    request: ReviseScheduleDraftRequestV1,
    signal: AbortSignal,
  ): Promise<ScheduleDraftV1> {
    const path = `${draftPath(generationId)}/${revision}`;
    return draftOf(generationId, await this.send('POST', path, request, signal));
  }

  async applyProposal(
    generationId: string,
    proposalId: string,
    request: ApplyProposalRequestV1,
    signal: AbortSignal,
  ): Promise<ScheduleDraftV1> {
    const path = `/adjustment-proposals/${encodeURIComponent(proposalId)}/apply`;
    return draftOf(generationId, await this.send('POST', path, request, signal));
  }
}

function generationPath(generationId: string): string {
  return `/schedule-generations/${encodeURIComponent(generationId)}`;
}

function draftPath(generationId: string): string {
  return `${generationPath(generationId)}/draft`;
}

function draftOf(generationId: string, answer: unknown): ScheduleDraftV1 {
  const draft = scheduleDraftV1.parse(answer);
  if (draft.generationId !== generationId) throw new Error('Brouillon incohérent');
  return draft;
}
