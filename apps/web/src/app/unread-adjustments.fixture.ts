import { AdjustmentState, ProposalState } from '@trame/web/scheduling/data-access';

const pending = () => new Promise<never>(() => undefined);

/** Pour les tests d'un autre sujet : le brouillon n'est jamais lu, la page montre le calcul. */
export function unreadAdjustments() {
  const gateway = {
    draft: pending,
    checkAdjustments: pending,
    adjust: pending,
    reviseDraft: pending,
    applyProposal: pending,
  };
  return [{ provide: AdjustmentState, useValue: new AdjustmentState(gateway) }, noProposals()];
}

/** Pour les tests d'un autre sujet : aucun assistant ne propose rien. */
export function noProposals() {
  const gateway = { proposals: pending, dismissProposal: pending };
  return { provide: ProposalState, useValue: new ProposalState(gateway) };
}
