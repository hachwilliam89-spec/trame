import { type DemoRefusal, readDemoRefusal } from '@trame/web/auth/data-access';

/** Le corps d'une erreur RFC 9457 : `type` la nomme, d'autres champs peuvent porter des faits. */
export type ProblemBody = Record<string, unknown>;

export class PlanningHttpError extends Error {
  constructor(
    readonly status: number,
    /** La limite de la démonstration qui a arrêté la requête (US-021). */
    readonly refusal?: DemoRefusal,
    /** Ce que l'API dit de l'erreur ; absent si la réponse vient d'une passerelle. */
    readonly problem?: ProblemBody,
  ) {
    super('Planning indisponible');
  }
}

/** Ce que les clients HTTP du planning partagent : l'identité, l'envoi et la lecture des erreurs. */
export class ApiClient {
  constructor(
    /** Le jeton du compte ; aucun pour un visiteur, que le cookie du site identifie. */
    private readonly token: () => Promise<string | undefined>,
    private readonly basePath = '/api/v1',
    private readonly request: typeof fetch = fetch,
  ) {}

  protected async send(
    method: 'POST' | 'PUT',
    path: string,
    body: unknown,
    signal: AbortSignal,
  ): Promise<unknown> {
    const response = await this.call(path, {
      method,
      body: JSON.stringify(body),
      headers: { 'content-type': 'application/json' },
      signal,
    });
    return response.json();
  }

  protected async call(path: string, options: RequestInit): Promise<Response> {
    const headers = new Headers(options.headers);
    const token = await this.token();
    if (token !== undefined) headers.set('authorization', 'Bearer ' + token);
    const execute = this.request;
    const response = await execute(this.basePath + path, {
      ...options,
      headers,
      redirect: 'error',
      credentials: token === undefined ? 'same-origin' : 'omit',
      cache: 'no-store',
    });
    if (!response.ok) {
      const problem = await problemOf(response.clone());
      throw new PlanningHttpError(response.status, await readDemoRefusal(response), problem);
    }
    return response;
  }
}

async function problemOf(response: Response): Promise<ProblemBody | undefined> {
  if (!response.headers.get('content-type')?.startsWith('application/problem+json')) {
    return undefined;
  }
  try {
    const body: unknown = await response.json();
    return typeof body === 'object' && body !== null ? { ...body } : undefined;
  } catch {
    return undefined;
  }
}
