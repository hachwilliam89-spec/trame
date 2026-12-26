import type { DemoScenarioImportV1 } from '@trame/shared/contracts/demo';
import { DemoHttpError } from '@trame/web/auth/data-access';
import { ImportedDataError, ScenarioImportApi } from './scenario-import-api';

const SCENARIO = { templateVersion: 1 } as DemoScenarioImportV1;
const SESSION = {
  siteId: '0190f0a0-0000-7000-8000-0000000000d2',
  weekStartsOn: '2026-12-28',
  expiresAt: '2026-12-27T10:00:00Z',
};
const CHECK = {
  summary: { employeeCount: 1, positionCount: 1, shiftTemplateCount: 1, requiredPlaceCount: 1 },
  warnings: [],
};

function apiAnswering(status: number, body: unknown) {
  const request = vi.fn<typeof fetch>(async () => Response.json(body, { status }));
  return { request, api: new ScenarioImportApi('/api/v1', request) };
}

describe('Échanges de l’import avec l’API (US-096)', () => {
  it('envoie les données lues au contrôle, jamais le fichier', async () => {
    const { api, request } = apiAnswering(200, CHECK);

    await expect(api.check(SCENARIO)).resolves.toEqual(CHECK);

    const [address, options] = request.mock.calls[0] ?? [];
    expect(address).toBe('/api/v1/demo/scenario-import/check');
    expect(options).toMatchObject({ method: 'POST', body: JSON.stringify(SCENARIO) });
  });

  it('confirme avec une clé, pour ne pas importer deux fois', async () => {
    const { api, request } = apiAnswering(200, SESSION);

    await expect(api.import(SCENARIO, 'cle-1')).resolves.toEqual(SESSION);

    const [address, options] = request.mock.calls[0] ?? [];
    expect(address).toBe('/api/v1/demo/scenario-import');
    expect(options?.headers).toMatchObject({ 'idempotency-key': 'cle-1' });
  });

  it('rend la liste des données refusées', async () => {
    const errors = [{ pointer: '#/needs', detail: 'Aucun besoin.', code: 'no_need' }];
    const { api } = apiAnswering(400, { status: 400, errors });

    await expect(api.check(SCENARIO)).rejects.toMatchObject({
      errors: [{ pointer: '#/needs', detail: 'Aucun besoin.' }],
    });
    await expect(api.check(SCENARIO)).rejects.toBeInstanceOf(ImportedDataError);
  });

  it.each([400, 401, 500])('signale une réponse %i sans liste d’erreurs', async (status) => {
    const { api } = apiAnswering(status, { status });

    await expect(api.check(SCENARIO)).rejects.toBeInstanceOf(DemoHttpError);
  });
});
