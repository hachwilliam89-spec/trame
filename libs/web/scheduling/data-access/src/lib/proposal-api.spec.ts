import type { AdjustmentProposalV1 } from '@trame/shared/contracts/scheduling';
import { ProposalApi } from './proposal-api';

const GENERATION = '0190f0a0-0000-7000-8000-0000000000a1';
const PROPOSAL: AdjustmentProposalV1 = {
  id: '0190f0a0-0000-7000-8000-0000000000b1',
  generationId: GENERATION,
  adjustment: {
    removed: [{ shiftId: 'lundi', employeeId: '0190f0a0-0000-7000-8000-000000000041' }],
    added: [],
  },
  status: 'OUTDATED',
  check: null,
  createdAt: '2026-12-26T19:00:00Z',
};

function apiAnswering(answer: () => Response) {
  const request = vi.fn<typeof fetch>(async () => answer());
  return { request, api: new ProposalApi(async () => undefined, '/api/v1', request) };
}

describe('Échanges des propositions d’un assistant avec l’API (#168)', () => {
  const { signal } = new AbortController();

  it('lit celles du planning affiché', async () => {
    const { api, request } = apiAnswering(() => Response.json({ proposals: [PROPOSAL] }));

    await expect(api.proposals(GENERATION, signal)).resolves.toEqual([PROPOSAL]);

    expect(request.mock.calls[0]?.[0]).toBe(`/api/v1/schedule-generations/${GENERATION}/proposals`);
  });

  it('en écarte une, sans attendre de contenu en réponse', async () => {
    const { api, request } = apiAnswering(() => new Response(null, { status: 204 }));

    await expect(api.dismissProposal('../demo', signal)).resolves.toBeUndefined();

    const [address, options] = request.mock.calls[0] ?? [];
    expect(address).toBe('/api/v1/adjustment-proposals/..%2Fdemo/dismiss');
    expect(options).toMatchObject({ method: 'POST', credentials: 'same-origin' });
  });
});
