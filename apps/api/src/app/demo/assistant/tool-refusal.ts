import {
  AdjustmentCheckUnavailableError,
  InapplicableAdjustmentError,
  ScenarioChangedError,
  ScheduleSupersededError,
  TooManyPendingProposalsError,
} from '@trame/api/scheduling/application';
import { DemoLimitReachedError } from '../access/demo-limits';
import { DemoSessionEndedError } from '../access/replace-demo-scenario';
import { InvalidAssistantRequestError } from './assistant-filters';

const SECONDS_PER_MINUTE = 60;

/** L'accès du visiteur ne comprend pas ce droit : il a pu être donné avant que l'outil existe. */
export class ProposalNotAuthorizedError extends Error {
  constructor() {
    super(
      'Le visiteur vous a autorisé à lire sa démonstration, pas à proposer un changement. Demandez-lui de déconnecter TRame puis de l’autoriser de nouveau. En attendant, check_change reste possible.',
    );
  }
}

/** Erreurs dont le message est écrit pour être lu tel quel. */
const EXPLAINED_ERRORS = [
  DemoSessionEndedError,
  InvalidAssistantRequestError,
  ProposalNotAuthorizedError,
  ScenarioChangedError,
  ScheduleSupersededError,
  TooManyPendingProposalsError,
];

/** Le motif à donner à l'assistant, ou rien si l'erreur est inattendue. */
export function refusalOf(error: unknown): string | undefined {
  if (error instanceof DemoLimitReachedError) {
    const minutes = Math.ceil(error.retryAfterSeconds / SECONDS_PER_MINUTE);
    const delay = minutes === 1 ? '1 minute' : `${String(minutes)} minutes`;
    return `Trop de demandes de ce type en une heure pour cette démonstration. Réessayez dans ${delay}.`;
  }
  if (error instanceof AdjustmentCheckUnavailableError) {
    return `${error.message} Réessayez dans un instant.`;
  }
  if (error instanceof InapplicableAdjustmentError) {
    return 'Ce changement ne correspond pas au planning affiché : une affectation à retirer n’y est pas, une affectation à ajouter y est déjà, ou le créneau est complet. Relisez read_planning et read_coverage.';
  }
  const explained = EXPLAINED_ERRORS.find((expected) => error instanceof expected);
  return explained !== undefined && error instanceof Error ? error.message : undefined;
}
