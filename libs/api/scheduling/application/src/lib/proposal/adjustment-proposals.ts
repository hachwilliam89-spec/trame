import type { AdjustmentProposal } from '@trame/api/scheduling/domain';

export interface ProposalWeek {
  organizationId: string;
  siteId: string;
  /** Lundi de la semaine. */
  weekStartsOn: Temporal.PlainDate;
}

export interface AdjustmentProposals {
  find(organizationId: string, proposalId: string): Promise<AdjustmentProposal | undefined>;
  /** Celles que la personne voit encore, de la plus ancienne à la plus récente. */
  listOpen(week: ProposalWeek): Promise<AdjustmentProposal[]>;
  /** Les dernières, décidées ou non, de la plus récente à la plus ancienne. */
  listRecent(week: ProposalWeek, limit: number): Promise<AdjustmentProposal[]>;
  /**
   * Ajoute la proposition s'il en reste moins de `maxPending` en attente pour sa semaine. Deux
   * ajouts simultanés ne prennent pas la même dernière place.
   *
   * @returns faux si la limite est atteinte.
   */
  add(proposal: AdjustmentProposal, maxPending: number): Promise<boolean>;
  /** Enregistre l'état et la fermeture, seulement si la proposition n'est pas déjà fermée. */
  save(proposal: AdjustmentProposal): Promise<void>;
}
