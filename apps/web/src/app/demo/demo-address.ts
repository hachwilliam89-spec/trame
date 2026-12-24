import { inject } from '@angular/core';
import { type CanActivateFn, Router } from '@angular/router';
import type { DemoSessionV1 } from '@trame/shared/contracts/demo';
import { DemoVisit } from '@trame/web/auth/data-access';

/** L'adresse du planning préparé pour ce visiteur. */
export function demoPlanningQuery({ siteId, weekStartsOn }: DemoSessionV1) {
  return { site: siteId, semaine: weekStartsOn };
}

/** Après un retour au scénario initial, une ancienne adresse désigne un entrepôt effacé. */
export const redirectVisitorToOwnSite: CanActivateFn = (route) => {
  const session = inject(DemoVisit).session();
  if (session === undefined || route.queryParamMap.get('site') === session.siteId) return true;
  return inject(Router).createUrlTree(['/planning'], { queryParams: demoPlanningQuery(session) });
};

/** Le diagnostic est réservé aux comptes : l'accueil d'un visiteur est son planning. */
export const redirectVisitorToPlanning: CanActivateFn = () => {
  const session = inject(DemoVisit).session();
  if (session === undefined) return true;
  return inject(Router).createUrlTree(['/planning'], { queryParams: demoPlanningQuery(session) });
};
