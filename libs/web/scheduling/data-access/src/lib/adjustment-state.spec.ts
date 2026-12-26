import { problemTypes } from '@trame/shared/contracts/problem-types';
import type {
  AdjustmentCheckV1,
  ScheduleAdjustmentV1,
  ScheduleDraftV1,
} from '@trame/shared/contracts/scheduling';
import { AuthenticationRequired } from '@trame/web/auth/data-access';
import { AdjustmentState } from './adjustment-state';
import { PlanningHttpError } from './api-client';
import type { AdjustmentGateway } from './gateways';

const GENERATION = 'A';
const CAMILLE = '0190f0a0-0000-7000-8000-000000000041';
const removal: ScheduleAdjustmentV1 = {
  removed: [{ shiftId: 'lundi-matin', employeeId: CAMILLE }],
  added: [],
};
const accepted: AdjustmentCheckV1 = {
  verdict: 'FEASIBLE',
  accepted: true,
  violations: [],
  coverage: [],
};
const refused: AdjustmentCheckV1 = { ...accepted, verdict: 'INFEASIBLE', accepted: false };

function draftAt(version: number, generationId = GENERATION): ScheduleDraftV1 {
  return {
    generationId,
    version,
    schedule: { assignments: [], shortfalls: [] },
    adjustments: version > 0 ? [removal] : [],
    violations: [],
    canUndo: version > 0,
    canRedo: false,
    updatedAt: null,
  };
}

function problem(status: number, type: string, facts: object = {}): PlanningHttpError {
  return new PlanningHttpError(status, undefined, { type, ...facts });
}

/** Une promesse que le test tient ouverte. */
function pending<Value>() {
  let resolve: (value: Value) => void = () => undefined;
  const promise = new Promise<Value>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

describe('État des ajustements à la main (US-072)', () => {
  function fakeGateway() {
    return {
      draft: vi.fn<AdjustmentGateway['draft']>(async (id) => draftAt(0, id)),
      checkAdjustments: vi.fn<AdjustmentGateway['checkAdjustments']>(async (_id, adjustments) =>
        adjustments.map(() => accepted),
      ),
      adjust: vi.fn<AdjustmentGateway['adjust']>(async () => draftAt(1)),
      reviseDraft: vi.fn<AdjustmentGateway['reviseDraft']>(async () => draftAt(2)),
      applyProposal: vi.fn<AdjustmentGateway['applyProposal']>(async () => draftAt(1)),
    };
  }
  let gateway: ReturnType<typeof fakeGateway>;
  let state: AdjustmentState;

  beforeEach(() => {
    gateway = fakeGateway();
    state = new AdjustmentState(gateway);
  });

  it('BDD Retrouver ses ajustements : lit le brouillon du planning affiché', async () => {
    gateway.draft.mockResolvedValue(draftAt(3));

    await state.open(GENERATION);

    expect(state.phase()).toBe('ready');
    expect(state.draft()?.version).toBe(3);
  });

  it('oublie le brouillon d’un planning remplacé pendant sa lecture', async () => {
    const first = pending<ScheduleDraftV1>();
    gateway.draft.mockReturnValueOnce(first.promise);

    const opening = state.open(GENERATION);
    await state.open('B');
    first.resolve(draftAt(3));
    await opening;

    expect(state.draft()?.generationId).toBe('B');
  });

  it('signale un brouillon illisible, puis le relit', async () => {
    gateway.draft.mockRejectedValueOnce(new Error('réseau'));

    await state.open(GENERATION);
    expect(state.phase()).toBe('unavailable');

    await state.reload();
    expect(state.phase()).toBe('ready');
  });

  it('demande une nouvelle session quand la connexion a expiré', async () => {
    gateway.draft.mockRejectedValueOnce(new AuthenticationRequired());

    await state.open(GENERATION);

    expect(state.phase()).toBe('expired');
  });

  it('fait vérifier les ajustements possibles, sans rien enregistrer', async () => {
    await state.open(GENERATION);
    const answer = pending<AdjustmentCheckV1[]>();
    gateway.checkAdjustments.mockReturnValueOnce(answer.promise);

    const checking = state.check([removal]);
    expect(state.checking()).toBe(true);
    answer.resolve([refused]);
    await checking;

    expect(state.checking()).toBe(false);
    expect(state.checks()).toEqual([refused]);
    expect(gateway.adjust).not.toHaveBeenCalled();
  });

  it('n’appelle pas le moteur quand il n’y a rien à vérifier', async () => {
    await state.open(GENERATION);

    await state.check([]);

    expect(state.checks()).toEqual([]);
    expect(gateway.checkAdjustments).not.toHaveBeenCalled();
  });

  it('ne garde que la dernière vérification demandée', async () => {
    await state.open(GENERATION);
    const first = pending<AdjustmentCheckV1[]>();
    gateway.checkAdjustments.mockReturnValueOnce(first.promise);

    const checking = state.check([removal]);
    await state.check([removal]);
    first.resolve([refused]);
    await checking;

    expect(state.checks()).toEqual([accepted]);
  });

  it('enregistre un ajustement sur la version lue, et oublie les vérifications dépassées', async () => {
    await state.open(GENERATION);
    await state.check([removal]);

    await expect(state.adjust(removal)).resolves.toBe(true);

    expect(gateway.adjust).toHaveBeenCalledWith(
      GENERATION,
      { expectedVersion: 0, adjustment: removal },
      expect.any(AbortSignal),
    );
    expect(state.draft()?.version).toBe(1);
    expect(state.checks()).toBeUndefined();
  });

  it('n’envoie pas deux ajustements à la fois', async () => {
    await state.open(GENERATION);
    const answer = pending<ScheduleDraftV1>();
    gateway.adjust.mockReturnValueOnce(answer.promise);

    const saving = state.adjust(removal);
    expect(state.saving()).toBe(true);
    await expect(state.adjust(removal)).resolves.toBe(false);
    answer.resolve(draftAt(1));
    await saving;

    expect(gateway.adjust).toHaveBeenCalledOnce();
    expect(state.saving()).toBe(false);
  });

  it('annule, rétablit et revient au planning calculé', async () => {
    await state.open(GENERATION);

    await state.revise('undo');
    await state.revise('abandon');

    const revisions = gateway.reviseDraft.mock.calls.map(([, revision, body]) => [revision, body]);
    expect(revisions).toEqual([
      ['undo', { expectedVersion: 0 }],
      ['abandon', { expectedVersion: 2 }],
    ]);
  });

  it('BDD Ajustement refusé : garde les faits donnés par le moteur et le planning affiché', async () => {
    await state.open(GENERATION);
    gateway.adjust.mockRejectedValue(
      problem(422, problemTypes.adjustmentRefused, { check: refused }),
    );

    await expect(state.adjust(removal)).resolves.toBe(false);

    expect(state.failure()).toEqual({ kind: 'refused', check: refused });
    expect(state.draft()?.version).toBe(0);
  });

  it.each([
    ['changed', problem(409, problemTypes.scheduleDraftChanged)],
    ['changed', problem(409, 'about:blank')],
    ['scenario-changed', problem(409, problemTypes.scenarioChanged)],
    ['superseded', problem(409, problemTypes.scheduleSuperseded)],
    ['engine-unavailable', problem(503, problemTypes.adjustmentCheckUnavailable)],
    ['unavailable', new PlanningHttpError(502)],
    ['unavailable', new Error('réseau')],
  ])('BDD distingue l’échec « %s »', async (kind, error) => {
    await state.open(GENERATION);
    gateway.adjust.mockRejectedValue(error);

    await state.adjust(removal);

    expect(state.failure()?.kind).toBe(kind);
  });

  it('dit quand réessayer après la limite de la démonstration', async () => {
    await state.open(GENERATION);
    const retryAt = '2026-12-26T16:00:00.000Z';
    gateway.checkAdjustments.mockRejectedValue(
      new PlanningHttpError(429, { kind: 'quota', retryAfterSeconds: 60, retryAt }),
    );

    await state.check([removal]);

    expect(state.failure()).toEqual({ kind: 'limited', retryAt });
  });

  it('BDD Conflit entre deux onglets : relit la version à jour et oublie l’échec', async () => {
    await state.open(GENERATION);
    gateway.adjust.mockRejectedValue(problem(409, problemTypes.scheduleDraftChanged));
    await state.adjust(removal);
    gateway.draft.mockResolvedValue(draftAt(4));

    await state.reload();

    expect(state.failure()).toBeUndefined();
    expect(state.draft()?.version).toBe(4);
  });

  it('vide tout quand plus aucun planning n’est affiché', async () => {
    await state.open(GENERATION);

    await state.open(undefined);

    expect(state.phase()).toBe('idle');
    expect(state.draft()).toBeUndefined();
  });

  it('Appliquer une proposition : envoie la version affichée, et montre le brouillon rendu', async () => {
    await state.open(GENERATION);

    await expect(state.applyProposal('proposition-1')).resolves.toBe(true);

    const [generationId, proposalId, request] = gateway.applyProposal.mock.calls[0] ?? [];
    expect([generationId, proposalId]).toEqual([GENERATION, 'proposition-1']);
    expect(request).toEqual({ expectedVersion: 0 });
    expect(state.draft()?.version).toBe(1);
  });

  it('Proposition dépassée : le planning a changé, rien n’est appliqué', async () => {
    gateway.applyProposal.mockRejectedValue(problem(409, problemTypes.proposalOutdated));
    await state.open(GENERATION);

    await expect(state.applyProposal('proposition-1')).resolves.toBe(false);

    expect(state.failure()).toEqual({ kind: 'changed' });
    expect(state.draft()?.version).toBe(0);
  });
});
