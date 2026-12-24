import { demoSessionV1, type DemoSessionV1 } from '@trame/shared/contracts/demo';
import { type DemoRefusal, readDemoRefusal } from './demo-refusal';
import type { DemoGateway } from './demo-visit';

export class DemoHttpError extends Error {
  constructor(
    readonly status: number,
    readonly refusal?: DemoRefusal,
  ) {
    super('Démonstration indisponible');
  }
}

/** La session de démonstration, portée par un cookie que cette page ne peut pas lire (ADR-0039). */
export class DemoApi implements DemoGateway {
  constructor(
    private readonly basePath: string,
    private readonly request: typeof fetch = fetch,
  ) {}

  async current(): Promise<DemoSessionV1 | undefined> {
    const response = await this.send('/demo/session', { method: 'GET' });
    if (response.status === 401) return undefined;
    return readSession(response);
  }

  async enter(key: string): Promise<DemoSessionV1> {
    return readSession(await this.post('/demo/session', key));
  }

  async reset(key: string): Promise<DemoSessionV1> {
    return readSession(await this.post('/demo/session/reset', key));
  }

  private post(path: string, key: string): Promise<Response> {
    return this.send(path, { method: 'POST', headers: { 'idempotency-key': key } });
  }

  private send(path: string, options: RequestInit): Promise<Response> {
    const execute = this.request;
    return execute(this.basePath + path, {
      ...options,
      credentials: 'same-origin',
      redirect: 'error',
      cache: 'no-store',
    });
  }
}

async function readSession(response: Response): Promise<DemoSessionV1> {
  if (!response.ok) throw new DemoHttpError(response.status, await readDemoRefusal(response));
  return demoSessionV1.parse(await response.json());
}
