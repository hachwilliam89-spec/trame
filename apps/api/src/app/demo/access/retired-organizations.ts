/**
 * Délai avant d'effacer une organisation abandonnée. Son accès est déjà coupé ; ce délai laisse
 * finir une requête commencée juste avant, qui écrirait sinon après la purge.
 */
const IN_FLIGHT_GRACE = Temporal.Duration.from({ minutes: 5 });

export function purgeDateOf(retiredAt: Temporal.Instant): Temporal.Instant {
  return retiredAt.add(IN_FLIGHT_GRACE);
}

/** Organisations de démonstration abandonnées : les seules qu'une purge peut effacer. */
export interface RetiredOrganizations {
  add(organizationId: string, purgeAfter: Temporal.Instant): Promise<void>;
}
