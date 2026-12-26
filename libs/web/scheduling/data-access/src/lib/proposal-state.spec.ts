import type { AdjustmentProposalV1 } from '@trame/shared/contracts/scheduling';
import { PlanningHttpError } from './api-client';
import type { ProposalGateway } from './gateways';
import { ProposalState } from './proposal-state';

const GENERATION = 'A';

function proposal(id: string): AdjustmentProposalV1 {
  return {
    id,
    generationId: GENERATION,
    adjustment: { removed: [], added: [] },
    status: 'PENDING',
    check: null,
    createdAt: '2026-12-26T19:00:00Z',
  };
}

describe('Propositions d’un assistant (#168)', () => {
  const gateway = {
    proposals: vi.fn<ProposalGateway['proposals']>(),
    dismissProposal: vi.fn<ProposalGateway['dismissProposal']>(),
  };
  let state: ProposalState;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.resetAllMocks();
    gateway.proposals.mockResolvedValue([]);
    gateway.dismissProposal.mockResolvedValue(undefined);
    state = new ProposalState(gateway);
  });
  afterEach(() => {
    state.leave();
    vi.useRealTimers();
  });

  /** Laisse passer le temps, et les réponses arrivées entre-temps. */
  async function wait(seconds: number): Promise<void> {
    await vi.advanceTimersByTimeAsync(seconds * 1000);
  }

  function shownIds(): string[] {
    return state.proposals().map(({ id }) => id);
  }

  it('BDD Claude propose : la proposition arrive sans recharger la page', async () => {
    state.follow(GENERATION);
    await wait(0);
    expect(shownIds()).toEqual([]);

    gateway.proposals.mockResolvedValue([proposal('échange')]);
    await wait(5);

    expect(shownIds()).toEqual(['échange']);
  });

  it('relit moins souvent une proposition affichée, que le moteur vérifie à chaque lecture', async () => {
    gateway.proposals.mockResolvedValue([proposal('échange')]);
    state.follow(GENERATION);
    await wait(14);
    expect(gateway.proposals).toHaveBeenCalledTimes(1);

    await wait(1);

    expect(gateway.proposals).toHaveBeenCalledTimes(2);
  });

  it('page cachée : ne demande plus rien, et garde ce qui est affiché', async () => {
    gateway.proposals.mockResolvedValue([proposal('échange')]);
    state.follow(GENERATION);
    await wait(0);

    state.pause();
    await wait(60);

    expect(gateway.proposals).toHaveBeenCalledTimes(1);
    expect(shownIds()).toEqual(['échange']);
  });

  it('autre planning : oublie les propositions du précédent, même arrivées en retard', async () => {
    let answerLate: (proposals: AdjustmentProposalV1[]) => void = () => undefined;
    gateway.proposals.mockReturnValueOnce(new Promise((resolve) => (answerLate = resolve)));
    state.follow(GENERATION);

    state.follow('B');
    answerLate([proposal('échange')]);
    await wait(0);

    expect(shownIds()).toEqual([]);
    expect(gateway.proposals.mock.calls.map(([generationId]) => generationId)).toEqual(['A', 'B']);
  });

  it('Panne : garde ce qui est affiché et redemande plus tard', async () => {
    gateway.proposals.mockResolvedValueOnce([proposal('échange')]);
    gateway.proposals.mockRejectedValueOnce(new PlanningHttpError(502));
    gateway.proposals.mockResolvedValue([]);
    state.follow(GENERATION);

    await wait(15);
    expect(shownIds()).toEqual(['échange']);

    await wait(15);
    expect(shownIds()).toEqual([]);
  });

  it.each([401, 404])(
    'démo terminée ou planning introuvable (%i) : arrête de demander',
    async (status) => {
      gateway.proposals.mockRejectedValue(new PlanningHttpError(status));
      state.follow(GENERATION);

      await wait(60);

      expect(gateway.proposals).toHaveBeenCalledTimes(1);
    },
  );

  it('BDD Refuser : la proposition disparaît, l’autre reste', async () => {
    gateway.proposals.mockResolvedValueOnce([proposal('échange'), proposal('don')]);
    gateway.proposals.mockResolvedValue([proposal('don')]);
    state.follow(GENERATION);
    await wait(0);

    await expect(state.dismiss('échange')).resolves.toBe(true);

    expect(gateway.dismissProposal.mock.calls[0]?.[0]).toBe('échange');
    expect(shownIds()).toEqual(['don']);
  });

  it('Refus perdu : la proposition reste affichée, et peut être refusée de nouveau', async () => {
    gateway.proposals.mockResolvedValue([proposal('échange')]);
    gateway.dismissProposal.mockRejectedValueOnce(new PlanningHttpError(502));
    state.follow(GENERATION);
    await wait(0);

    await expect(state.dismiss('échange')).resolves.toBe(false);
    expect(state.dismissing()).toBe(false);
    expect(shownIds()).toEqual(['échange']);

    await expect(state.dismiss('échange')).resolves.toBe(true);
  });

  it('déjà écartée dans un autre onglet : la retire aussi ici', async () => {
    gateway.proposals.mockResolvedValueOnce([proposal('échange')]);
    gateway.dismissProposal.mockRejectedValue(new PlanningHttpError(404));
    state.follow(GENERATION);
    await wait(0);

    await expect(state.dismiss('échange')).resolves.toBe(true);

    expect(shownIds()).toEqual([]);
  });

  it('une lecture partie avant la décision ne ramène pas la proposition', async () => {
    let answerLate: (proposals: AdjustmentProposalV1[]) => void = () => undefined;
    gateway.proposals.mockResolvedValueOnce([proposal('échange')]);
    gateway.proposals.mockReturnValueOnce(new Promise((resolve) => (answerLate = resolve)));
    state.follow(GENERATION);
    await wait(15);

    await state.dismiss('échange');
    answerLate([proposal('échange')]);
    await wait(0);

    expect(shownIds()).toEqual([]);
  });
});
