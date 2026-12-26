import { DemoHttpError } from '@trame/web/auth/data-access';
import { AssistantAuthorizationApi } from './assistant-authorization-api';

const REQUEST = {
  applicationName: 'Claude',
  returnHost: 'claude.ai',
  isLocalProgram: false,
  canPropose: true,
};
const RETURN_URL = 'https://trame.test/api/v1/oauth/auth/demande-1';

function apiAnswering(status: number, body: unknown) {
  const request = vi.fn<typeof fetch>(async () => Response.json(body, { status }));
  return { request, api: new AssistantAuthorizationApi('/api/v1', request) };
}

describe('Échanges de la page d’autorisation avec l’API (#168)', () => {
  it('lit la demande sans rien décider', async () => {
    const { api, request } = apiAnswering(200, REQUEST);

    await expect(api.describe('demande-1')).resolves.toEqual(REQUEST);

    const [address, options] = request.mock.calls[0] ?? [];
    expect(address).toBe('/api/v1/assistant-authorizations/demande-1/request');
    expect(options).toMatchObject({ method: 'GET', credentials: 'same-origin' });
  });

  it.each([
    ['approve', 'approval'],
    ['refuse', 'refusal'],
  ] as const)('%s : rend l’adresse où le navigateur continue', async (decision, step) => {
    const { api, request } = apiAnswering(200, { returnUrl: RETURN_URL });

    await expect(api[decision]('demande-1')).resolves.toBe(RETURN_URL);

    const [address, options] = request.mock.calls[0] ?? [];
    expect(address).toBe(`/api/v1/assistant-authorizations/demande-1/${step}`);
    expect(options).toMatchObject({ method: 'POST', credentials: 'same-origin' });
  });

  it('garde le statut d’un refus, et ne laisse pas l’adresse choisir une autre route', async () => {
    const { api, request } = apiAnswering(404, { status: 404 });

    await expect(api.describe('../demo')).rejects.toMatchObject({ status: 404 });
    await expect(api.describe('../demo')).rejects.toBeInstanceOf(DemoHttpError);
    expect(request.mock.calls[0]?.[0]).toBe('/api/v1/assistant-authorizations/..%2Fdemo/request');
  });
});
