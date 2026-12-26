import { problemTypes } from '@trame/shared/contracts/problem-types';
import type { ScheduleAdjustmentV1 } from '@trame/shared/contracts/scheduling';
import { AdjustmentApi } from './adjustment-api';
import { PlanningHttpError } from './api-client';

const GENERATION = '0190f0a0-0000-7000-8000-0000000000a1';
const CAMILLE = '0190f0a0-0000-7000-8000-000000000041';
const PATH = `/api/v1/schedule-generations/${GENERATION}`;
const draft = {
  generationId: GENERATION,
  version: 3,
  schedule: { assignments: [], shortfalls: [] },
  adjustments: [],
  violations: [],
  canUndo: false,
  canRedo: false,
  updatedAt: null,
};
const accepted = { verdict: 'FEASIBLE', accepted: true, violations: [], coverage: [] };

/** `fetch` simulé : garde chaque requête et rend la réponse choisie. */
function fakeFetch(answer: (body: { adjustments: unknown[] }) => Response) {
  const requests: { path: string; method: string; body: unknown }[] = [];
  const request: typeof fetch = (input, options) => {
    const body = options?.body === undefined ? undefined : JSON.parse(String(options.body));
    requests.push({ path: String(input), method: options?.method ?? 'GET', body });
    return Promise.resolve(answer(body));
  };
  return { requests, api: new AdjustmentApi(async () => 'jeton', '/api/v1', request) };
}

function removal(shiftId: string): ScheduleAdjustmentV1 {
  return { removed: [{ shiftId, employeeId: CAMILLE }], added: [] };
}

describe('Client HTTP des ajustements à la main (US-072)', () => {
  const signal = new AbortController().signal;

  it('lit le brouillon, l’ajuste et le révise avec la version attendue', async () => {
    const { api, requests } = fakeFetch(() => Response.json(draft));
    const adjustment = removal('lundi-matin');

    await expect(api.draft(GENERATION, signal)).resolves.toEqual(draft);
    await api.adjust(GENERATION, { expectedVersion: 3, adjustment }, signal);
    await api.reviseDraft(GENERATION, 'undo', { expectedVersion: 4 }, signal);

    expect(requests).toEqual([
      { path: `${PATH}/draft`, method: 'GET', body: undefined },
      {
        path: `${PATH}/draft/adjustments`,
        method: 'POST',
        body: { expectedVersion: 3, adjustment },
      },
      { path: `${PATH}/draft/undo`, method: 'POST', body: { expectedVersion: 4 } },
    ]);
  });

  it('refuse le brouillon d’une autre génération', async () => {
    const { api } = fakeFetch(() => Response.json({ ...draft, generationId: CAMILLE }));

    await expect(api.draft(GENERATION, signal)).rejects.toThrow('Brouillon incohérent');
  });

  it('découpe une longue vérification en demandes de 100, et garde l’ordre', async () => {
    const { api, requests } = fakeFetch(({ adjustments }) =>
      Response.json({ checks: adjustments.map(() => accepted) }),
    );
    const adjustments = Array.from({ length: 101 }, (_, index) => removal(`créneau-${index}`));

    await expect(api.checkAdjustments(GENERATION, adjustments, signal)).resolves.toHaveLength(101);

    expect(requests.map((request) => request.path)).toEqual([
      `${PATH}/adjustment-checks`,
      `${PATH}/adjustment-checks`,
    ]);
    expect(requests[1]?.body).toEqual({ adjustments: [removal('créneau-100')] });
  });

  it('refuse une réponse qui ne juge pas chaque ajustement', async () => {
    const { api } = fakeFetch(() => Response.json({ checks: [accepted] }));

    await expect(
      api.checkAdjustments(GENERATION, [removal('A'), removal('B')], signal),
    ).rejects.toThrow('Vérification incomplète');
  });

  it('garde ce que l’API dit d’une erreur', async () => {
    const problem = { type: problemTypes.scheduleDraftChanged, currentVersion: 4 };
    const { api } = fakeFetch(
      () =>
        new Response(JSON.stringify(problem), {
          status: 409,
          headers: { 'content-type': 'application/problem+json' },
        }),
    );

    const failure = await api.draft(GENERATION, signal).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(PlanningHttpError);
    expect((failure as PlanningHttpError).problem).toEqual(problem);
  });
});
