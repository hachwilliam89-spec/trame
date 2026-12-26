import type { Route } from '@angular/router';
import { AuthorizationPage } from './authorization-page';
import { ClosedAuthorizationPage } from './closed-authorization-page';

/** L'API renvoie ici le navigateur quand un assistant demande à lire la démonstration (ADR-0046). */
export const authorizationRoutes: Route[] = [
  { path: 'refusee', component: ClosedAuthorizationPage, data: { reason: 'refused' } },
  { path: 'expiree', component: ClosedAuthorizationPage, data: { reason: 'expired' } },
  { path: 'indisponible', component: ClosedAuthorizationPage, data: { reason: 'unavailable' } },
  { path: ':authorizationId', component: AuthorizationPage },
];
