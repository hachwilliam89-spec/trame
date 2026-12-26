import { computed, signal } from '@angular/core';
import type { DemoSessionV1 } from '@trame/shared/contracts/demo';
import { DemoHttpError } from './demo-api';
import type { DemoRefusal } from './demo-refusal';
import type { WebSession } from './session';

export interface DemoGateway {
  /** La démonstration de ce navigateur, s'il en a une. */
  current(): Promise<DemoSessionV1 | undefined>;
  enter(key: string): Promise<DemoSessionV1>;
  reset(key: string): Promise<DemoSessionV1>;
}

/** Pourquoi l'entrée ou le retour au scénario initial n'a pas abouti. */
export type DemoFailure = DemoRefusal | { kind: 'too-many-entries' | 'unavailable' };

/** La visite sans compte : entrer, retrouver sa démonstration, revenir au scénario initial. */
export class DemoVisit {
  private readonly sessionState = signal<DemoSessionV1 | undefined>(undefined);
  private readonly waitingState = signal<DemoSessionV1 | undefined>(undefined);
  private readonly busyState = signal<'entering' | 'resetting' | undefined>(undefined);
  private readonly failureState = signal<DemoFailure | undefined>(undefined);

  /** La démonstration ouverte ; vide pour un compte, et après la fin. */
  readonly session = computed(() => (this.hasEnded() ? undefined : this.sessionState()));
  readonly hasEnded = computed(
    () => this.sessionState() !== undefined && this.web.status() === 'expired',
  );
  /** La démonstration à reprendre depuis l'accueil, sans l'ouvrir d'elle-même. */
  readonly waiting = this.waitingState.asReadonly();
  readonly busy = this.busyState.asReadonly();
  readonly failure = this.failureState.asReadonly();

  /** Gardées tant que la réponse n'est pas connue : réessayer ne crée pas un second entrepôt. */
  private entryKey?: string;
  private resetKey?: string;

  constructor(
    private readonly api: DemoGateway,
    private readonly web: WebSession,
    private readonly keys: () => string,
    readonly isOpen: boolean,
  ) {}

  /** Au chargement de la page. Un compte connecté passe avant une démonstration. */
  async restore(): Promise<void> {
    if (this.web.status() === 'authenticated') return;
    const session = await this.current();
    if (session !== undefined) this.welcome(session);
  }

  /** Pour une personne qui a un compte : la démonstration lui est proposée, pas ouverte. */
  async lookUp(): Promise<void> {
    this.waitingState.set(await this.current());
  }

  async enter(): Promise<DemoSessionV1 | undefined> {
    const session = await this.prepare();
    if (session !== undefined) this.welcome(session);
    return session;
  }

  /** Trouve ou crée la démonstration de ce navigateur, sans quitter l'espace ouvert. */
  async prepare(): Promise<DemoSessionV1 | undefined> {
    if (this.busy() !== undefined) return undefined;
    this.begin('entering');
    this.entryKey ??= this.keys();
    try {
      const session = await this.api.enter(this.entryKey);
      this.entryKey = undefined;
      return session;
    } catch (error) {
      // 409 : cette tentative est trop ancienne pour être reprise.
      if (statusOf(error) === 409) this.entryKey = undefined;
      this.failureState.set(entryFailureOf(error));
      return undefined;
    } finally {
      this.busyState.set(undefined);
    }
  }

  async reset(): Promise<DemoSessionV1 | undefined> {
    if (this.busy() !== undefined || this.session() === undefined) return undefined;
    this.begin('resetting');
    this.resetKey ??= this.keys();
    try {
      const session = await this.api.reset(this.resetKey);
      this.resetKey = undefined;
      this.welcome(session);
      return session;
    } catch (error) {
      if (isDemoOver(error)) this.end();
      else this.failureState.set(demoFailureOf(error));
      return undefined;
    } finally {
      this.busyState.set(undefined);
    }
  }

  /** Un import a remplacé l'entrepôt du visiteur (US-096). */
  adopt(session: DemoSessionV1): void {
    this.welcome(session);
  }

  /** L'API ne connaît plus cette démonstration. */
  end(): void {
    this.web.expire();
  }

  forgetFailure(): void {
    this.failureState.set(undefined);
  }

  private async current(): Promise<DemoSessionV1 | undefined> {
    if (!this.isOpen) return undefined;
    try {
      return await this.api.current();
    } catch {
      // L'accueil reste utilisable : « Essayer la démo » retrouvera la même session.
      return undefined;
    }
  }

  private begin(operation: 'entering' | 'resetting'): void {
    this.failureState.set(undefined);
    this.busyState.set(operation);
  }

  private welcome(session: DemoSessionV1): void {
    this.sessionState.set(session);
    this.waitingState.set(undefined);
    this.web.welcomeVisitor(session.siteId);
  }
}

/** Sans refus de l'API, un 429 vient de la limite par adresse IP, posée devant elle. */
function entryFailureOf(error: unknown): DemoFailure {
  const failure = demoFailureOf(error);
  const isProxyLimit = failure.kind === 'unavailable' && statusOf(error) === 429;
  return isProxyLimit ? { kind: 'too-many-entries' } : failure;
}

export function demoFailureOf(error: unknown): DemoFailure {
  const refusal = error instanceof DemoHttpError ? error.refusal : undefined;
  return refusal ?? { kind: 'unavailable' };
}

/** La démonstration est finie, ou son entrepôt a été remplacé ailleurs. */
export function isDemoOver(error: unknown): boolean {
  const status = statusOf(error);
  return status === 401 || status === 404;
}

function statusOf(error: unknown): number | undefined {
  return error instanceof DemoHttpError ? error.status : undefined;
}
