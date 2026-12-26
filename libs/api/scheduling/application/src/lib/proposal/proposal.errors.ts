import { MAX_PENDING_PROPOSALS } from '@trame/api/scheduling/domain';

export class ProposalNotFoundError extends Error {
  constructor() {
    super('Proposition introuvable.');
  }
}

/** Déjà décidée, ou faite sur un planning qui a changé depuis. */
export class ProposalOutdatedError extends Error {
  constructor() {
    super('Cette proposition ne correspond plus au planning. Rien n’a été modifié.');
  }
}

export class TooManyPendingProposalsError extends Error {
  constructor() {
    super(
      `${String(MAX_PENDING_PROPOSALS)} propositions attendent déjà un choix. Appliquez-en ou refusez-en une avant d’en ajouter.`,
    );
  }
}
