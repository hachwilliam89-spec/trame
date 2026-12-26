import { signal } from '@angular/core';
import type { AssistantAuthorizationV1 } from '@trame/shared/contracts/demo';
import {
  type DemoFailure,
  demoFailureOf,
  DemoHttpError,
  type DemoVisit,
} from '@trame/web/auth/data-access';

export interface AssistantAuthorizationGateway {
  describe(authorizationId: string): Promise<AssistantAuthorizationV1>;
  /** L'adresse où le navigateur continue, après un accord ou un refus. */
  approve(authorizationId: string): Promise<string>;
  refuse(authorizationId: string): Promise<string>;
}

export interface AskingStep {
  kind: 'asking';
  request: AssistantAuthorizationV1;
  isDeciding: boolean;
  /** La décision n'est pas partie : le visiteur peut recommencer. */
  failure: DemoFailure | undefined;
}

export type AuthorizationStep = { kind: 'loading' | 'expired' | 'unavailable' } | AskingStep;

/** Un assistant demande à lire la démonstration : le visiteur accepte ou refuse (ADR-0046). */
export class AssistantAuthorization {
  private readonly stepState = signal<AuthorizationStep>({ kind: 'loading' });
  readonly step = this.stepState.asReadonly();

  private authorizationId = '';

  constructor(
    private readonly api: AssistantAuthorizationGateway,
    private readonly visit: Pick<DemoVisit, 'lookUp'>,
  ) {}

  async open(authorizationId: string): Promise<void> {
    this.authorizationId = authorizationId;
    this.stepState.set({ kind: 'loading' });
    try {
      const request = await this.api.describe(authorizationId);
      this.stepState.set({ kind: 'asking', request, isDeciding: false, failure: undefined });
    } catch (error) {
      this.stepState.set({ kind: isUnknownRequest(error) ? 'expired' : 'unavailable' });
    }
  }

  approve(): Promise<string | undefined> {
    return this.decide(() => this.api.approve(this.authorizationId));
  }

  refuse(): Promise<string | undefined> {
    return this.decide(() => this.api.refuse(this.authorizationId));
  }

  /** L'adresse où continuer ; rien si la décision n'a pas été enregistrée. */
  private async decide(send: () => Promise<string>): Promise<string | undefined> {
    const step = this.step();
    if (step.kind !== 'asking' || step.isDeciding) return undefined;
    this.stepState.set({ ...step, isDeciding: true, failure: undefined });
    try {
      // La page part : les boutons restent inactifs jusque-là.
      return await send();
    } catch (error) {
      await this.explain(error, step);
      return undefined;
    }
  }

  private async explain(error: unknown, step: AskingStep): Promise<void> {
    if (isUnknownRequest(error)) {
      this.stepState.set({ kind: 'expired' });
      return;
    }
    const isDemoEnded = error instanceof DemoHttpError && error.status === 401;
    // La page propose alors d'ouvrir une démonstration : ce n'est pas une panne.
    if (isDemoEnded) await this.visit.lookUp();
    const failure = isDemoEnded ? undefined : demoFailureOf(error);
    this.stepState.set({ ...step, isDeciding: false, failure });
  }
}

/** Demande échue, déjà réglée, ou ouverte dans un autre navigateur. */
function isUnknownRequest(error: unknown): boolean {
  return error instanceof DemoHttpError && error.status === 404;
}
