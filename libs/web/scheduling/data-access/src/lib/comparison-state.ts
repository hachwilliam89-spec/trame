import { signal } from '@angular/core';
import type { ScheduleGenerationV1 } from '@trame/shared/contracts/scheduling';
import { AuthenticationRequired, type WebIdentity } from '@trame/web/auth/data-access';
import type { PlanningGateway } from './gateways';
import { PlanningHttpError } from './api-client';
import type { ComparisonAddress } from './planning-address';
import { canManagePlanning, planningAccountScope } from './planning-access';
import { readPlanningCatalog, type PlanningCatalog } from './planning-catalog';

/** Lecture d'une comparaison. `refused` : deux générations d'un autre site ou d'une autre semaine. */
export type ComparisonPhase =
  'idle' | 'loading' | 'ready' | 'refused' | 'missing' | 'forbidden' | 'expired' | 'unavailable';

export interface ComparedGenerations {
  before: ScheduleGenerationV1;
  after: ScheduleGenerationV1;
}

/** Ce qui empêche de comparer deux générations ; le site d'abord, car il change aussi la semaine. */
export function comparisonGap(
  before: ScheduleGenerationV1,
  after: ScheduleGenerationV1,
): 'site' | 'week' | undefined {
  if (before.siteId !== after.siteId) return 'site';
  if (before.weekStartsOn !== after.weekStartsOn) return 'week';
  return undefined;
}

/**
 * Les deux générations d'une adresse de comparaison (US-095). Leur site et leur semaine sont
 * vérifiés avant de lire le catalogue : une comparaison refusée ne charge rien de plus.
 */
export class ComparisonState {
  private readonly phaseState = signal<ComparisonPhase>('idle');
  private readonly generationsState = signal<ComparedGenerations | undefined>(undefined);
  private readonly catalogState = signal<PlanningCatalog | undefined>(undefined);

  readonly phase = this.phaseState.asReadonly();
  readonly generations = this.generationsState.asReadonly();
  readonly catalog = this.catalogState.asReadonly();

  private scope?: string;
  private canManage = false;
  private address?: ComparisonAddress;
  private abort?: AbortController;

  constructor(private readonly api: PlanningGateway) {}

  /** Au changement de compte : vide l'état, puis rouvre l'adresse demandée si le compte le peut. */
  async identify(identity: WebIdentity | undefined): Promise<void> {
    const scope = planningAccountScope(identity);
    const canManage = canManagePlanning(identity);
    if (scope === this.scope && canManage === this.canManage) return;
    this.disconnect();
    this.scope = scope;
    this.canManage = canManage;
    this.clear(identity !== undefined && !canManage ? 'forbidden' : 'idle');
    const address = this.address;
    if (canManage && address !== undefined) await this.open(address);
  }

  /** Ouvre la comparaison ; avant que le compte soit connu, l'adresse est seulement retenue. */
  async open(address: ComparisonAddress): Promise<void> {
    this.address = address;
    if (!this.canManage) return;
    const operation = this.begin();
    this.clear('loading');
    try {
      const generations = await this.readGenerations(address, operation.signal);
      if (!this.current(operation)) return;
      if (comparisonGap(generations.before, generations.after) !== undefined) {
        this.generationsState.set(generations);
        this.phaseState.set('refused');
        return;
      }
      const catalog = await readPlanningCatalog(
        this.api,
        generations.after.siteId,
        operation.signal,
      );
      if (!this.current(operation)) return;
      this.generationsState.set(generations);
      this.catalogState.set(catalog);
      this.phaseState.set('ready');
    } catch (error) {
      if (this.current(operation)) this.clear(phaseOf(error));
    }
  }

  disconnect(): void {
    this.abort?.abort();
  }

  private async readGenerations(
    address: ComparisonAddress,
    signal: AbortSignal,
  ): Promise<ComparedGenerations> {
    const [before, after] = await Promise.all([
      this.api.generation(address.beforeId, signal),
      this.api.generation(address.afterId, signal),
    ]);
    return { before, after };
  }

  private begin(): AbortController {
    this.abort?.abort();
    this.abort = new AbortController();
    return this.abort;
  }

  private current(operation: AbortController): boolean {
    return this.abort === operation && !operation.signal.aborted;
  }

  private clear(phase: ComparisonPhase): void {
    this.generationsState.set(undefined);
    this.catalogState.set(undefined);
    this.phaseState.set(phase);
  }
}

/** 403 et 404 se confondent : une génération d'un autre espace est dite introuvable. */
function phaseOf(error: unknown): ComparisonPhase {
  if (error instanceof AuthenticationRequired) return 'expired';
  if (!(error instanceof PlanningHttpError)) return 'unavailable';
  if (error.status === 401) return 'expired';
  if (error.status === 403 || error.status === 404) return 'missing';
  return 'unavailable';
}
