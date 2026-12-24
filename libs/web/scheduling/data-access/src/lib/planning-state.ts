import { computed, signal } from '@angular/core';
import type {
  PositionV1,
  ShiftTemplateV1,
  SiteV1,
  SkillV1,
} from '@trame/shared/contracts/organization';
import type {
  ScheduleGenerationProgressV1,
  ScheduleGenerationV1,
  StartScheduleGenerationRequestV1,
} from '@trame/shared/contracts/scheduling';
import type { EmployeeV1 } from '@trame/shared/contracts/staff';
import {
  AuthenticationRequired,
  type DemoRefusal,
  isDemoVisitor,
  type WebIdentity,
} from '@trame/web/auth/data-access';
import type { PlanningAddress } from './planning-address';
import type { PlanningGateway } from './gateways';
import { PlanningHttpError } from './planning-api';

/** Chargement de la semaine demandée. */
export type PlanningPhase =
  'idle' | 'loading' | 'ready' | 'forbidden' | 'missing' | 'expired' | 'unavailable';

/**
 * `reading-result` : relecture de la génération après le flux. `lost` : réponse au lancement
 * incertaine, à retenter avec la même clé. `interrupted` : suivi à reprendre sans relancer.
 * `limited` : une limite de la démonstration a refusé le calcul, sans rien lancer (US-021).
 */
export type PlanningRequest =
  | 'idle'
  | 'sending'
  | 'following'
  | 'reading-result'
  | 'lost'
  | 'interrupted'
  | 'rejected'
  | 'limited';

/** Aucun calcul n'est en cours de lancement ni de suivi. */
const SETTLED_REQUESTS: ReadonlySet<PlanningRequest> = new Set(['idle', 'rejected', 'limited']);

/** Libellés du site : la génération ne porte que des identifiants (aucun nom n'est copié). */
export interface PlanningCatalog {
  site: SiteV1;
  positions: PositionV1[];
  /** Les libellés des habilitations ; leurs échéances viennent de l'instantané du calcul. */
  skills: SkillV1[];
  shiftTemplates: ShiftTemplateV1[];
  employees: EmployeeV1[];
}

/** Clé d'idempotence d'un lancement dont la réponse n'est pas encore arrivée. */
interface PendingStart {
  request: StartScheduleGenerationRequestV1;
  key: string;
}

/**
 * Planning d'une semaine. `latestAttempt` porte le message sur le calcul en cours ou son issue ;
 * `latestSchedule`, le dernier planning exploitable, reste affiché quand un nouvel essai échoue.
 */
export class PlanningState {
  private readonly phaseState = signal<PlanningPhase>('idle');
  private readonly catalogState = signal<PlanningCatalog | undefined>(undefined);
  private readonly attemptState = signal<ScheduleGenerationV1 | null>(null);
  private readonly scheduleState = signal<ScheduleGenerationV1 | null>(null);
  private readonly requestState = signal<PlanningRequest>('idle');

  private readonly limitState = signal<DemoRefusal | undefined>(undefined);

  readonly phase = this.phaseState.asReadonly();
  readonly catalog = this.catalogState.asReadonly();
  readonly latestAttempt = this.attemptState.asReadonly();
  readonly latestSchedule = this.scheduleState.asReadonly();
  readonly request = this.requestState.asReadonly();
  /** La limite qui a refusé le dernier lancement, tant qu'elle dure. */
  readonly limit = this.limitState.asReadonly();
  /** Du lancement à l'issue connue : le scénario ne change pas pendant ce temps (US-094). */
  readonly isCalculating = computed(() => {
    const attempt = this.latestAttempt();
    if (attempt !== null && !isFinished(attempt)) return true;
    return !SETTLED_REQUESTS.has(this.request());
  });

  private scope?: string;
  private canManage = false;
  private week?: PlanningAddress;
  private pending?: PendingStart;
  private abort?: AbortController;
  private limitTimer?: ReturnType<typeof setTimeout>;

  constructor(
    private readonly api: PlanningGateway,
    private readonly keys: () => string,
  ) {}

  /**
   * Au changement de compte ou d'organisation : abandonne les requêtes et vide l'état. La semaine
   * demandée par l'adresse est rouverte pour le nouveau compte, s'il peut la lire.
   */
  async identify(identity: WebIdentity | undefined): Promise<void> {
    const scope = planningAccountScope(identity);
    const canManage = canManagePlanning(identity);
    if (scope === this.scope && canManage === this.canManage) return;
    this.disconnect();
    this.scope = scope;
    this.canManage = canManage;
    this.pending = undefined;
    this.clear(identity !== undefined && !canManage ? 'forbidden' : 'idle');
    const week = this.week;
    if (canManage && week !== undefined) await this.open(week.siteId, week.weekStartsOn);
  }

  listSites(signal: AbortSignal): Promise<SiteV1[]> {
    return this.api.listSites(signal);
  }

  readGeneration(id: string, signal: AbortSignal): Promise<ScheduleGenerationV1> {
    return this.api.generation(id, signal);
  }

  /** Ouvre la semaine ; avant que le compte soit connu, elle est seulement retenue. */
  async open(siteId: string, weekStartsOn: string): Promise<void> {
    this.week = { siteId, weekStartsOn };
    if (!this.canManage) return;
    const operation = this.begin();
    this.clear('loading');
    try {
      const [catalog, week] = await Promise.all([
        readPlanningCatalog(this.api, siteId, operation.signal),
        this.api.week(siteId, weekStartsOn, operation.signal),
      ]);
      if (!this.current(operation)) return;
      this.catalogState.set(catalog);
      this.attemptState.set(week.latestAttempt);
      this.scheduleState.set(week.latestSchedule);
      this.phaseState.set('ready');
      const attempt = week.latestAttempt;
      if (attempt !== null && !isFinished(attempt)) await this.follow(attempt.id, operation);
    } catch (error) {
      if (this.current(operation)) this.failReading(error);
    }
  }

  /**
   * Lance un calcul, au plus près du planning affiché s'il y en a un (US-065) ; sans effet tant que
   * le calcul précédent n'a pas d'issue.
   */
  async generate(): Promise<void> {
    const week = this.week;
    if (week === undefined || this.phase() !== 'ready' || this.isBusy()) return;
    const attempt = this.latestAttempt();
    if (attempt !== null && !isFinished(attempt)) return;
    const pending = this.pendingFor(week);
    const operation = this.begin();
    this.requestState.set('sending');
    let generation: ScheduleGenerationV1;
    try {
      generation = await this.api.start(pending.request, pending.key, operation.signal);
    } catch (error) {
      if (this.current(operation)) this.failStarting(error);
      return;
    }
    if (!this.current(operation)) return;
    this.pending = undefined;
    this.apply(generation);
    if (isFinished(generation)) this.requestState.set('idle');
    else await this.follow(generation.id, operation);
  }

  /** Reprend le suivi coupé du dernier calcul, puis relit son état. */
  async resume(): Promise<void> {
    const attempt = this.latestAttempt();
    if (this.request() !== 'interrupted' || attempt === null) return;
    await this.follow(attempt.id, this.begin());
  }

  disconnect(): void {
    this.liftLimit();
    this.abort?.abort();
  }

  /** Suit le calcul jusqu'à la fin du flux, puis relit son état, que le flux ait abouti ou non. */
  private async follow(generationId: string, operation: AbortController): Promise<void> {
    this.requestState.set('following');
    try {
      await this.api.follow(
        generationId,
        (event) => this.receive(event, operation),
        operation.signal,
      );
    } catch (error) {
      if (error instanceof AuthenticationRequired) {
        if (this.current(operation)) this.failReading(error);
        return;
      }
    }
    if (!this.current(operation)) return;
    this.requestState.set('reading-result');
    let generation: ScheduleGenerationV1;
    try {
      generation = await this.api.generation(generationId, operation.signal);
    } catch (error) {
      if (!this.current(operation)) return;
      if (canRetry(error)) this.requestState.set('interrupted');
      else this.failReading(error);
      return;
    }
    if (!this.current(operation)) return;
    this.apply(generation);
    this.requestState.set(isFinished(generation) ? 'idle' : 'interrupted');
  }

  private receive(event: ScheduleGenerationProgressV1, operation: AbortController): void {
    const attempt = this.attemptState();
    if (!this.current(operation) || attempt?.id !== event.generationId) return;
    // Le flux signale la fin, mais seul le GET fournit le résultat complet.
    if (event.status === 'RUNNING') this.attemptState.set({ ...attempt, status: event.status });
    else this.requestState.set('reading-result');
  }

  private apply(generation: ScheduleGenerationV1): void {
    this.attemptState.set(generation);
    if (hasSchedule(generation)) this.scheduleState.set(generation);
  }

  /** La même demande et la même clé tant que la réponse au lancement n'est pas arrivée. */
  private pendingFor(week: PlanningAddress): PendingStart {
    const pending = this.pending;
    if (
      pending?.request.siteId === week.siteId &&
      pending.request.weekStartsOn === week.weekStartsOn
    )
      return pending;
    const reference = this.latestSchedule()?.id;
    const request =
      reference === undefined ? { ...week } : { ...week, referenceGenerationId: reference };
    this.pending = { request, key: this.keys() };
    return this.pending;
  }

  private isBusy(): boolean {
    const request = this.request();
    return request === 'sending' || request === 'following' || request === 'reading-result';
  }

  private failReading(error: unknown): void {
    this.clear(phaseOf(error));
  }

  private failStarting(error: unknown): void {
    if (error instanceof PlanningHttpError && error.refusal !== undefined) {
      this.waitForLimit(error.refusal);
      return;
    }
    if (canRetry(error)) {
      // Une passerelle peut répondre 504 alors que l'API a déjà créé la génération.
      this.requestState.set('lost');
      return;
    }
    this.pending = undefined;
    if (error instanceof PlanningHttpError && error.status === 422) {
      this.requestState.set('rejected');
      return;
    }
    this.clear(phaseOf(error));
  }

  /** L'écran redevient normal dès que la limite est levée, sans relancer de calcul. */
  private waitForLimit(refusal: DemoRefusal): void {
    this.requestState.set('limited');
    this.limitState.set(refusal);
    if (refusal.retryAfterSeconds === undefined) return;
    this.limitTimer = setTimeout(() => {
      this.liftLimit();
      this.requestState.set('idle');
    }, refusal.retryAfterSeconds * 1000);
  }

  private liftLimit(): void {
    clearTimeout(this.limitTimer);
    this.limitState.set(undefined);
  }

  private clear(phase: PlanningPhase): void {
    this.catalogState.set(undefined);
    this.attemptState.set(null);
    this.scheduleState.set(null);
    this.requestState.set('idle');
    this.phaseState.set(phase);
  }

  private begin(): AbortController {
    this.liftLimit();
    this.abort?.abort();
    this.abort = new AbortController();
    return this.abort;
  }

  private current(operation: AbortController): boolean {
    return this.abort === operation && !operation.signal.aborted;
  }
}

function isFinished(generation: ScheduleGenerationV1): boolean {
  return generation.status === 'SUCCEEDED' || generation.status === 'FAILED';
}

/** Un planning exploitable : issue `OPTIMAL` ou `FEASIBLE`, comme `latestSchedule` côté API. */
function hasSchedule(generation: ScheduleGenerationV1): boolean {
  const status = generation.outcome?.result.status;
  return status === 'OPTIMAL' || status === 'FEASIBLE';
}

function canRetry(error: unknown): boolean {
  if (error instanceof AuthenticationRequired) return false;
  if (!(error instanceof PlanningHttpError)) return true;
  return (
    error.status === 408 || error.status === 429 || (error.status >= 500 && error.status < 600)
  );
}

function phaseOf(error: unknown): PlanningPhase {
  if (error instanceof AuthenticationRequired) return 'expired';
  if (!(error instanceof PlanningHttpError)) return 'unavailable';
  const phases: Record<number, PlanningPhase> = {
    401: 'expired',
    403: 'forbidden',
    404: 'missing',
  };
  return phases[error.status] ?? 'unavailable';
}

/** Les libellés du site, lus ensemble : l'écran Planning et la comparaison les partagent. */
export async function readPlanningCatalog(
  api: PlanningGateway,
  siteId: string,
  signal: AbortSignal,
): Promise<PlanningCatalog> {
  const [site, positions, skills, shiftTemplates, employees] = await Promise.all([
    api.site(siteId, signal),
    api.positions(siteId, signal),
    api.skills(signal),
    api.shiftTemplates(siteId, signal),
    api.employees(siteId, signal),
  ]);
  return { site, positions, skills, shiftTemplates, employees };
}

export function planningAccountScope(identity: WebIdentity | undefined): string | undefined {
  if (identity === undefined) return undefined;
  return JSON.stringify([identity.organizationId, identity.subject]);
}

/** Un visiteur gère le planning de son propre entrepôt de démonstration (US-021). */
export function canManagePlanning(identity: WebIdentity | undefined): boolean {
  if (isDemoVisitor(identity)) return true;
  return identity?.roles.some((role) => role === 'admin' || role === 'manager') ?? false;
}
