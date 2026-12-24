import { signal } from '@angular/core';
import { failureOf, retryOf, type SaveFailure, type SaveRefusal } from './saved-values';

/** Lit une liste, avec ce qui en dépend, et y applique un changement demandé par un bouton d'enregistrement. */
export interface ListStore<Items, Change> {
  read(signal: AbortSignal): Promise<Items>;
  /** Enregistre le changement et rend la liste à jour. */
  apply(items: Items, change: Change, signal: AbortSignal): Promise<Items>;
  /** Vrai si la liste contient déjà l'effet du changement. */
  isApplied(items: Items, change: Change): boolean;
}

export interface ChangeRefusal<Change> {
  reason: SaveRefusal['reason'];
  change: Change;
  retryAt?: SaveRefusal['retryAt'];
}

/**
 * Une liste du scénario dont chaque changement est enregistré par un bouton (US-094) : une absence,
 * les horaires d'un créneau. Après un échec, la liste est relue : une réponse perdue peut cacher un
 * enregistrement réussi, et le renvoyer créerait un doublon.
 */
export class SavedList<Items, Change> {
  private readonly itemsState;
  private readonly savingState = signal(false);
  private readonly refusalState = signal<ChangeRefusal<Change> | undefined>(undefined);

  /** Ce que l'API a confirmé. */
  readonly items;
  readonly saving = this.savingState.asReadonly();
  readonly refusal = this.refusalState.asReadonly();

  constructor(
    initial: Items,
    private readonly store: ListStore<Items, Change>,
    private readonly abandoned: AbortSignal,
    private readonly expire: () => void,
  ) {
    this.itemsState = signal(initial);
    this.items = this.itemsState.asReadonly();
  }

  /** Vrai si le changement est enregistré. Sans effet pendant un autre enregistrement. */
  async submit(change: Change): Promise<boolean> {
    return this.exclusively(() => this.save(change));
  }

  /** Reprend le changement refusé, après avoir vérifié qu'il n'a pas déjà abouti. */
  async retry(): Promise<boolean> {
    const change = this.refusal()?.change;
    if (change === undefined) return false;
    return this.exclusively(async () => {
      const failure = await this.readAgain();
      if (failure !== undefined) return this.refuse(failure, change);
      return this.store.isApplied(this.items(), change) || this.save(change);
    });
  }

  private async exclusively(operation: () => Promise<boolean>): Promise<boolean> {
    if (this.saving()) return false;
    this.savingState.set(true);
    this.refusalState.set(undefined);
    const isSaved = await operation();
    this.savingState.set(false);
    return isSaved;
  }

  private async save(change: Change): Promise<boolean> {
    try {
      const items = await this.store.apply(this.items(), change, this.abandoned);
      if (!this.abandoned.aborted) this.itemsState.set(items);
      return true;
    } catch (error) {
      const failure = failureOf(error);
      if (failure === 'expired') return this.refuse(failure, change);
      const readFailure = await this.readAgain();
      if (readFailure !== undefined) return this.refuse(readFailure, change);
      return this.store.isApplied(this.items(), change) || this.refuse(failure, change, error);
    }
  }

  private async readAgain(): Promise<SaveFailure | undefined> {
    try {
      const items = await this.store.read(this.abandoned);
      if (!this.abandoned.aborted) this.itemsState.set(items);
      return undefined;
    } catch (error) {
      return failureOf(error);
    }
  }

  private refuse(failure: SaveFailure, change: Change, error?: unknown): false {
    if (this.abandoned.aborted) return false;
    if (failure === 'expired') this.expire();
    else this.refusalState.set({ reason: failure, change, ...retryOf(error) });
    return false;
  }
}
