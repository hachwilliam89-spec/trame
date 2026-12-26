import {
  assistantAuthorizationDecisionV1,
  type AssistantAuthorizationV1,
  assistantAuthorizationV1,
} from '@trame/shared/contracts/demo';
import { DemoHttpError, readDemoRefusal } from '@trame/web/auth/data-access';
import type { AssistantAuthorizationGateway } from './assistant-authorization';

/** La demande d'un assistant, que deux cookies illisibles par cette page relient au visiteur. */
export class AssistantAuthorizationApi implements AssistantAuthorizationGateway {
  constructor(
    private readonly basePath: string,
    private readonly request: typeof fetch = fetch,
  ) {}

  async describe(authorizationId: string): Promise<AssistantAuthorizationV1> {
    const response = await this.send(authorizationId, 'request', 'GET');
    return assistantAuthorizationV1.parse(await response.json());
  }

  approve(authorizationId: string): Promise<string> {
    return this.decide(authorizationId, 'approval');
  }

  refuse(authorizationId: string): Promise<string> {
    return this.decide(authorizationId, 'refusal');
  }

  private async decide(authorizationId: string, decision: string): Promise<string> {
    const response = await this.send(authorizationId, decision, 'POST');
    return assistantAuthorizationDecisionV1.parse(await response.json()).returnUrl;
  }

  private async send(authorizationId: string, step: string, method: string): Promise<Response> {
    const execute = this.request;
    const address = `${this.basePath}/assistant-authorizations/${encodeURIComponent(authorizationId)}/${step}`;
    const response = await execute(address, {
      method,
      credentials: 'same-origin',
      redirect: 'error',
      cache: 'no-store',
    });
    if (!response.ok) throw new DemoHttpError(response.status, await readDemoRefusal(response));
    return response;
  }
}
