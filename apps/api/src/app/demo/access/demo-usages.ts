import type { DemoLoad } from './demo-limits';

export type DemoUsageKind = 'GENERATION' | 'WRITE' | 'RESET' | 'ASSISTANT_READ' | 'PROPOSAL';

/**
 * Durée au-delà de laquelle une demande de calcul admise mais jamais confirmée est tenue pour
 * perdue, par exemple après un arrêt de l'API. Une demande normale est confirmée en moins d'une
 * seconde.
 */
const UNSETTLED_LIFETIME = Temporal.Duration.from({ minutes: 1 });

export function unsettledSince(now: Temporal.Instant): Temporal.Instant {
  return now.subtract(UNSETTLED_LIFETIME);
}

/** Consommation des quotas par session. */
export interface DemoUsages {
  /** Fait attendre toute autre admission de cette session jusqu'à la fin de la transaction. */
  lockSession(sessionId: string): Promise<void>;
  /** Les usages postérieurs à `since`, du plus ancien au plus récent. */
  listSince(
    sessionId: string,
    kind: DemoUsageKind,
    since: Temporal.Instant,
  ): Promise<Temporal.Instant[]>;
  record(sessionId: string, kind: DemoUsageKind, at: Temporal.Instant): Promise<string>;
  hasUnsettledGeneration(sessionId: string, since: Temporal.Instant): Promise<boolean>;
  /** La demande de calcul est enregistrée : sa génération fait désormais foi. */
  settle(usageId: string, at: Temporal.Instant): Promise<void>;
  /** La demande de calcul a échoué : elle ne consomme pas le quota. */
  cancel(usageId: string): Promise<void>;
}

/** Charge commune à toutes les démonstrations. */
export interface DemoCapacity {
  /**
   * Lit la charge sous un verrou commun, gardé jusqu'à la fin de la transaction : deux demandes
   * simultanées ne prennent pas la même dernière place.
   */
  lockAndRead(now: Temporal.Instant): Promise<DemoLoad>;
}
