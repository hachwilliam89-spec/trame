import {
  demoScenarioImportCheckV1,
  type DemoScenarioImportCheckV1,
  type DemoScenarioImportV1,
  demoSessionV1,
  type DemoSessionV1,
} from '@trame/shared/contracts/demo';
import { DemoHttpError, readDemoRefusal } from '@trame/web/auth/data-access';
import { z } from 'zod';
import type { ScenarioImportGateway } from './scenario-import';

/** La liste `errors` d'une réponse 400 (RFC 9457), réduite à ce que l'écran montre. */
const refusedData = z.object({
  errors: z.array(z.object({ pointer: z.string(), detail: z.string() })).min(1),
});

export type ImportedDataProblem = z.infer<typeof refusedData>['errors'][number];

/** L'API a lu les données et en refuse certaines. */
export class ImportedDataError extends Error {
  constructor(readonly errors: readonly ImportedDataProblem[]) {
    super('Données importées refusées');
  }
}

/** Le contrôle et l'import, dans la session de démonstration portée par le cookie (ADR-0039). */
export class ScenarioImportApi implements ScenarioImportGateway {
  constructor(
    private readonly basePath: string,
    private readonly request: typeof fetch = fetch,
  ) {}

  async check(scenario: DemoScenarioImportV1): Promise<DemoScenarioImportCheckV1> {
    const response = await this.post('/demo/scenario-import/check', scenario);
    return demoScenarioImportCheckV1.parse(await response.json());
  }

  async import(scenario: DemoScenarioImportV1, key: string): Promise<DemoSessionV1> {
    const response = await this.post('/demo/scenario-import', scenario, { 'idempotency-key': key });
    return demoSessionV1.parse(await response.json());
  }

  private async post(
    path: string,
    scenario: DemoScenarioImportV1,
    headers: Record<string, string> = {},
  ): Promise<Response> {
    const execute = this.request;
    const response = await execute(this.basePath + path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(scenario),
      credentials: 'same-origin',
      redirect: 'error',
      cache: 'no-store',
    });
    if (response.ok) return response;
    if (response.status === 400) await throwRefusedData(response);
    throw new DemoHttpError(response.status, await readDemoRefusal(response));
  }
}

async function throwRefusedData(response: Response): Promise<void> {
  const body: unknown = await response.json().catch(() => undefined);
  const refusal = refusedData.safeParse(body);
  if (refusal.success) throw new ImportedDataError(refusal.data.errors);
}
