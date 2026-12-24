/** Lecture des générations que le moteur n'a pas encore terminées. */
export interface PendingGenerations {
  countOf(organizationIds: readonly string[]): Promise<number>;
}

/** Calculs en attente ou en cours, pour un ensemble d'organisations donné. */
export class CountPendingGenerations {
  constructor(private readonly pending: PendingGenerations) {}

  execute(organizationIds: readonly string[]): Promise<number> {
    return organizationIds.length === 0
      ? Promise.resolve(0)
      : this.pending.countOf(organizationIds);
  }
}
