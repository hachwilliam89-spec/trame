import { computed, signal } from '@angular/core';
import { AuthenticationRequired } from '@trame/web/auth/data-access';
import { PlanningHttpError } from './planning-api';

/** Les valeurs d'une table du scénario, par clé : un besoin, une règle. */
export type ScenarioValues = ReadonlyMap<string, number>;

/** Lit et écrit toute la table ; l'écriture porte la révision lue. */
export interface ValueStore<Source extends { revision: number }> {
  read(signal: AbortSignal): Promise<Source>;
  write(expectedRevision: number, values: ScenarioValues, signal: AbortSignal): Promise<Source>;
  valuesOf(source: Source): ScenarioValues;
}

/**
 * Pourquoi des valeurs n'ont pas été enregistrées. `conflict` : la table a changé ailleurs, elle a
 * été relue ; `refused` : l'API refuse la valeur ; `limited` : quota de la démonstration atteint ;
 * `failed` : panne, à réessayer.
 */
export interface SaveRefusal {
  reason: 'conflict' | 'refused' | 'limited' | 'failed';
  values: ScenarioValues;
  /** Instant ISO 8601 où le quota laisse réessayer. */
  retryAt?: string;
}

export type SaveFailure = SaveRefusal['reason'] | 'expired';

const NO_VALUES: ScenarioValues = new Map();

/**
 * Une table du scénario dont chaque changement est enregistré aussitôt (US-094). L'API remplace la
 * table entière sur la révision lue : il n'y a donc qu'une écriture à la fois, et les clics faits
 * pendant ce temps partent ensemble dans la suivante.
 */
export class SavedValues<Source extends { revision: number }> {
  private readonly sourceState;
  /** Valeurs choisies, pas encore confirmées par l'API. */
  private readonly draftState = signal<ScenarioValues>(NO_VALUES);
  private readonly savingState = signal(false);
  private readonly refusalState = signal<SaveRefusal | undefined>(undefined);

  readonly source;
  /** Ce que l'API a confirmé : c'est ce que le prochain calcul lira. */
  readonly saved = computed(() => this.store.valuesOf(this.source()));
  /** Ce que l'écran montre : les valeurs choisies par-dessus les valeurs enregistrées. */
  readonly values = computed<ScenarioValues>(
    () => new Map([...this.saved(), ...this.draftState()]),
  );
  readonly saving = this.savingState.asReadonly();
  readonly refusal = this.refusalState.asReadonly();

  constructor(
    initial: Source,
    private readonly store: ValueStore<Source>,
    private readonly abandoned: AbortSignal,
    private readonly expire: () => void,
  ) {
    this.sourceState = signal(initial);
    this.source = this.sourceState.asReadonly();
  }

  async change(key: string, value: number): Promise<void> {
    this.forgetRefused(key);
    this.draftState.update((draft) => new Map([...draft, [key, value]]));
    await this.saveDrafts();
  }

  /** Renvoie les valeurs qui n'ont pas été enregistrées, sur la dernière révision lue. */
  async retry(): Promise<void> {
    const refusal = this.refusal();
    if (refusal === undefined) return;
    this.refusalState.set(undefined);
    this.draftState.update((draft) => new Map([...refusal.values, ...draft]));
    await this.saveDrafts();
  }

  private async saveDrafts(): Promise<void> {
    if (this.saving()) return;
    this.savingState.set(true);
    while (this.draftState().size > 0 && !this.abandoned.aborted) await this.saveOnce();
    this.savingState.set(false);
  }

  private async saveOnce(): Promise<void> {
    const sent = this.draftState();
    try {
      const source = await this.store.write(this.source().revision, this.values(), this.abandoned);
      if (this.abandoned.aborted) return;
      this.sourceState.set(source);
      this.draftState.update((draft) => chosenSince(sent, draft));
    } catch (error) {
      if (!this.abandoned.aborted) await this.keepRefused(error);
    }
  }

  /** Met de côté les valeurs non enregistrées : l'écran revient à ce que l'API a confirmé. */
  private async keepRefused(error: unknown): Promise<void> {
    const failure = failureOf(error);
    const reason = failure === 'conflict' ? await this.readAgain() : failure;
    if (this.abandoned.aborted) return;
    const unsaved = new Map([...(this.refusal()?.values ?? NO_VALUES), ...this.draftState()]);
    this.draftState.set(NO_VALUES);
    if (reason === 'expired') {
      this.expire();
      return;
    }
    // Une réponse perdue peut cacher un enregistrement réussi : rien à remettre dans ce cas.
    const values = differentFrom(this.saved(), unsaved);
    this.refusalState.set(values.size > 0 ? { reason, values, ...retryOf(error) } : undefined);
  }

  private async readAgain(): Promise<SaveFailure> {
    try {
      const source = await this.store.read(this.abandoned);
      if (!this.abandoned.aborted) this.sourceState.set(source);
      return 'conflict';
    } catch (error) {
      return failureOf(error);
    }
  }

  private forgetRefused(key: string): void {
    const refusal = this.refusal();
    if (refusal === undefined) return;
    const values = new Map(refusal.values);
    values.delete(key);
    this.refusalState.set(values.size > 0 ? { ...refusal, values } : undefined);
  }
}

/** Les valeurs choisies depuis un envoi. Une clé absente de l'envoi n'est pas partie, même à 0. */
function chosenSince(sent: ScenarioValues, draft: ScenarioValues): ScenarioValues {
  return new Map([...draft].filter(([key, value]) => sent.get(key) !== value));
}

/** Les valeurs qui diffèrent de la table enregistrée, où une clé absente vaut 0. */
function differentFrom(saved: ScenarioValues, candidates: ScenarioValues): ScenarioValues {
  return new Map([...candidates].filter(([key, value]) => (saved.get(key) ?? 0) !== value));
}

/** Ce qu'une écriture échouée permet encore : relire, réessayer, ou se reconnecter. */
export function failureOf(error: unknown): SaveFailure {
  if (error instanceof AuthenticationRequired) return 'expired';
  if (!(error instanceof PlanningHttpError)) return 'failed';
  if (error.status === 401) return 'expired';
  if (error.status === 409) return 'conflict';
  if (error.refusal?.kind === 'quota') return 'limited';
  const canRetry = error.status === 408 || error.status === 429 || error.status >= 500;
  return canRetry ? 'failed' : 'refused';
}

/** L'heure où réessayer, si l'écriture a échoué sur un quota. */
export function retryOf(error: unknown): Pick<SaveRefusal, 'retryAt'> {
  const retryAt = error instanceof PlanningHttpError ? error.refusal?.retryAt : undefined;
  return retryAt === undefined ? {} : { retryAt };
}
