import { signal } from '@angular/core';
import type {
  AdjustmentCheckV1,
  ScheduleAdjustmentV1,
  ScheduleDraftV1,
} from '@trame/shared/contracts/scheduling';
import { AuthenticationRequired } from '@trame/web/auth/data-access';
import { adjustmentFailureOf, type AdjustmentFailure } from './adjustment-failure';
import { PlanningHttpError } from './api-client';
import type { AdjustmentGateway, DraftRevision } from './gateways';

/** Lecture du brouillon du planning affiché. */
export type DraftPhase = 'idle' | 'loading' | 'ready' | 'expired' | 'unavailable';

/**
 * Ajustements à la main du planning affiché (US-072). Chaque ajustement accepté est enregistré tout
 * de suite. Le moteur seul juge les règles : cette façade ne garde que ses réponses.
 */
export class AdjustmentState {
  private readonly phaseState = signal<DraftPhase>('idle');
  private readonly draftState = signal<ScheduleDraftV1 | undefined>(undefined);
  private readonly checksState = signal<AdjustmentCheckV1[] | undefined>(undefined);
  private readonly checkingState = signal(false);
  private readonly savingState = signal(false);
  private readonly failureState = signal<AdjustmentFailure | undefined>(undefined);

  readonly phase = this.phaseState.asReadonly();
  readonly draft = this.draftState.asReadonly();
  /** Les verdicts de la dernière vérification, dans l'ordre de la demande. */
  readonly checks = this.checksState.asReadonly();
  readonly checking = this.checkingState.asReadonly();
  readonly saving = this.savingState.asReadonly();
  readonly failure = this.failureState.asReadonly();

  private generationId?: string;
  private opening = new AbortController();
  private verification = new AbortController();

  constructor(private readonly api: AdjustmentGateway) {}

  /** Lit le brouillon d'un planning calculé ; sans planning affiché, vide l'état. */
  async open(generationId: string | undefined): Promise<void> {
    this.disconnect();
    this.generationId = generationId;
    this.draftState.set(undefined);
    this.phaseState.set('idle');
    await this.reload();
  }

  /** Relit le brouillon. Celui qui est affiché reste en place jusqu'à la réponse. */
  async reload(): Promise<void> {
    this.disconnect();
    const generationId = this.generationId;
    if (generationId === undefined) return;
    const operation = new AbortController();
    this.opening = operation;
    if (this.draft() === undefined) this.phaseState.set('loading');
    try {
      const draft = await this.api.draft(generationId, operation.signal);
      if (operation.signal.aborted) return;
      this.draftState.set(draft);
      this.phaseState.set('ready');
    } catch (error) {
      if (operation.signal.aborted) return;
      this.phaseState.set(isExpired(error) ? 'expired' : 'unavailable');
    }
  }

  /** Fait juger des ajustements possibles, sans rien enregistrer. La dernière demande l'emporte. */
  async check(adjustments: readonly ScheduleAdjustmentV1[]): Promise<void> {
    this.forgetChecks();
    this.failureState.set(undefined);
    const generationId = this.generationId;
    if (generationId === undefined) return;
    if (adjustments.length === 0) {
      this.checksState.set([]);
      return;
    }
    const operation = this.verification;
    this.checkingState.set(true);
    try {
      const checks = await this.api.checkAdjustments(generationId, adjustments, operation.signal);
      if (!operation.signal.aborted) this.checksState.set(checks);
    } catch (error) {
      if (!operation.signal.aborted) this.fail(error);
    }
    if (!operation.signal.aborted) this.checkingState.set(false);
  }

  /** Vrai si le moteur a accepté l'ajustement et qu'il est enregistré. */
  adjust(adjustment: ScheduleAdjustmentV1): Promise<boolean> {
    return this.write((generationId, expectedVersion, signal) =>
      this.api.adjust(generationId, { expectedVersion, adjustment }, signal),
    );
  }

  revise(revision: DraftRevision): Promise<boolean> {
    return this.write((generationId, expectedVersion, signal) =>
      this.api.reviseDraft(generationId, revision, { expectedVersion }, signal),
    );
  }

  /** Applique un changement proposé par un assistant (#168) ; il s'annule comme les autres. */
  applyProposal(proposalId: string): Promise<boolean> {
    return this.write((generationId, expectedVersion, signal) =>
      this.api.applyProposal(generationId, proposalId, { expectedVersion }, signal),
    );
  }

  /** Oublie une vérification en cours ou terminée : le choix qui l'a demandée n'est plus affiché. */
  forgetChecks(): void {
    this.verification.abort();
    this.verification = new AbortController();
    this.checksState.set(undefined);
    this.checkingState.set(false);
  }

  forgetFailure(): void {
    this.failureState.set(undefined);
  }

  disconnect(): void {
    this.opening.abort();
    this.forgetChecks();
    this.savingState.set(false);
    this.failureState.set(undefined);
  }

  private async write(
    send: (
      generationId: string,
      expectedVersion: number,
      signal: AbortSignal,
    ) => Promise<ScheduleDraftV1>,
  ): Promise<boolean> {
    const draft = this.draft();
    if (draft === undefined || this.saving()) return false;
    const { signal: abandoned } = this.opening;
    this.savingState.set(true);
    this.failureState.set(undefined);
    let isSaved = false;
    try {
      const saved = await send(draft.generationId, draft.version, abandoned);
      if (abandoned.aborted) return false;
      this.draftState.set(saved);
      this.forgetChecks();
      isSaved = true;
    } catch (error) {
      if (abandoned.aborted) return false;
      this.fail(error);
    }
    this.savingState.set(false);
    return isSaved;
  }

  private fail(error: unknown): void {
    if (isExpired(error)) this.phaseState.set('expired');
    else this.failureState.set(adjustmentFailureOf(error));
  }
}

function isExpired(error: unknown): boolean {
  if (error instanceof AuthenticationRequired) return true;
  return error instanceof PlanningHttpError && error.status === 401;
}
