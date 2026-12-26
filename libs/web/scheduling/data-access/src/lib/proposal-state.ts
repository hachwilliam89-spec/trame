import { signal } from '@angular/core';
import type { AdjustmentProposalV1 } from '@trame/shared/contracts/scheduling';
import { AuthenticationRequired } from '@trame/web/auth/data-access';
import { PlanningHttpError } from './api-client';
import type { ProposalGateway } from './gateways';

/** L'assistant propose depuis une autre page : la sienne doit montrer vite le changement. */
const WAITING_DELAY = 5_000;
/** À chaque lecture, le moteur vérifie de nouveau les propositions affichées. */
const OFFERED_DELAY = 15_000;
/** Session terminée, accès refusé ou planning introuvable : redemander n'y changera rien. */
const FINAL_STATUSES: readonly number[] = [401, 403, 404];
const NOT_FOUND = 404;

/**
 * Changements proposés par un assistant pour le planning affiché (#168). Cette façade les relit
 * tant que la page est visible ; seule la personne les applique (`AdjustmentState`) ou les refuse.
 */
export class ProposalState {
  private readonly proposalsState = signal<AdjustmentProposalV1[]>([]);
  private readonly dismissingState = signal(false);

  /** De la plus ancienne à la plus récente. */
  readonly proposals = this.proposalsState.asReadonly();
  readonly dismissing = this.dismissingState.asReadonly();

  private generationId?: string;
  private reading = new AbortController();
  private nextReading?: ReturnType<typeof setTimeout>;

  constructor(private readonly api: ProposalGateway) {}

  /** Lit les propositions de ce planning maintenant, puis régulièrement. */
  follow(generationId: string): void {
    if (generationId !== this.generationId) this.leave();
    this.pause();
    this.generationId = generationId;
    void this.read(generationId);
  }

  /** Arrête de lire, et garde ce qui est affiché. */
  pause(): void {
    this.reading.abort();
    this.reading = new AbortController();
    clearTimeout(this.nextReading);
  }

  /** Plus de planning affiché : ses propositions n'ont plus de sens. */
  leave(): void {
    this.pause();
    this.generationId = undefined;
    this.proposalsState.set([]);
    this.dismissingState.set(false);
  }

  /** Relit maintenant, par exemple quand le planning vient de changer. */
  refresh(): void {
    if (this.generationId !== undefined) this.follow(this.generationId);
  }

  /** Vrai si la proposition est écartée. */
  async dismiss(proposalId: string): Promise<boolean> {
    if (this.dismissing()) return false;
    this.dismissingState.set(true);
    const isDismissed = await this.sendDismissal(proposalId);
    this.dismissingState.set(false);
    if (isDismissed) this.settle(proposalId);
    return isDismissed;
  }

  /** La personne a décidé : une lecture partie avant ne doit pas ramener la proposition. */
  settle(proposalId: string): void {
    this.proposalsState.update((shown) => shown.filter(({ id }) => id !== proposalId));
    this.refresh();
  }

  private async sendDismissal(proposalId: string): Promise<boolean> {
    try {
      await this.api.dismissProposal(proposalId, new AbortController().signal);
      return true;
    } catch (error) {
      // Écartée dans un autre onglet : le résultat voulu est déjà là.
      return error instanceof PlanningHttpError && error.status === NOT_FOUND;
    }
  }

  private async read(generationId: string): Promise<void> {
    const { signal: abandoned } = this.reading;
    try {
      const proposals = await this.api.proposals(generationId, abandoned);
      if (abandoned.aborted) return;
      this.proposalsState.set(proposals);
    } catch (error) {
      if (abandoned.aborted || isFinal(error)) return;
    }
    const delay = this.proposals().length > 0 ? OFFERED_DELAY : WAITING_DELAY;
    this.nextReading = setTimeout(() => void this.read(generationId), delay);
  }
}

function isFinal(error: unknown): boolean {
  if (error instanceof AuthenticationRequired) return true;
  return error instanceof PlanningHttpError && FINAL_STATUSES.includes(error.status);
}
