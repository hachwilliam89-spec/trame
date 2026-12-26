/** Limites de la démonstration publique, réglées par configuration (US-021). */
export interface DemoLimits {
  generationsPerHour: number;
  writesPerHour: number;
  resetsPerHour: number;
  assistantReadsPerHour: number;
  assistantProposalsPerHour: number;
  activeSessions: number;
  pendingGenerations: number;
}

/** Charge de toutes les démonstrations réunies. */
export interface DemoLoad {
  activeSessions: number;
  pendingGenerations: number;
}

export type DemoLimitKind = 'QUOTA' | 'GENERATION_IN_PROGRESS' | 'CAPACITY';

export class DemoLimitReachedError extends Error {
  constructor(
    readonly kind: DemoLimitKind,
    message: string,
    readonly retryAfterSeconds: number,
  ) {
    super(message);
    this.name = 'DemoLimitReachedError';
  }
}

const QUOTA_WINDOW = Temporal.Duration.from({ hours: 1 });
const GENERATION_RETRY_SECONDS = 10;
const QUEUE_RETRY_SECONDS = 60;
const SESSIONS_RETRY_SECONDS = 600;

/** Début de l'heure glissante sur laquelle un quota est compté. */
export function quotaWindowStart(now: Temporal.Instant): Temporal.Instant {
  return now.subtract(QUOTA_WINDOW);
}

/**
 * @param occurrences Les usages de l'heure glissante, du plus ancien au plus récent.
 * @throws DemoLimitReachedError avec le délai exact avant qu'une place se libère.
 */
export function ensureWithinQuota(
  occurrences: readonly Temporal.Instant[],
  limit: number,
  now: Temporal.Instant,
): void {
  const blocking = occurrences.at(-limit);
  if (occurrences.length < limit || blocking === undefined) {
    return;
  }
  const wait = now.until(blocking.add(QUOTA_WINDOW)).total('seconds');
  throw new DemoLimitReachedError(
    'QUOTA',
    'La limite horaire de cette action est atteinte pour cette démonstration.',
    Math.max(1, Math.ceil(wait)),
  );
}

export function ensureNoGenerationInProgress(inProgress: boolean): void {
  if (inProgress) {
    throw new DemoLimitReachedError(
      'GENERATION_IN_PROGRESS',
      'Un calcul est déjà en cours dans cette démonstration.',
      GENERATION_RETRY_SECONDS,
    );
  }
}

export function ensureRoomForGeneration(load: DemoLoad, limits: DemoLimits): void {
  if (load.pendingGenerations >= limits.pendingGenerations) {
    throw new DemoLimitReachedError(
      'CAPACITY',
      'Trop de calculs de démonstration sont en attente. Réessayez dans une minute.',
      QUEUE_RETRY_SECONDS,
    );
  }
}

export function ensureRoomForSession(load: DemoLoad, limits: DemoLimits): void {
  if (load.activeSessions >= limits.activeSessions) {
    throw new DemoLimitReachedError(
      'CAPACITY',
      'Toutes les démonstrations sont occupées pour le moment. Réessayez plus tard.',
      SESSIONS_RETRY_SECONDS,
    );
  }
}
