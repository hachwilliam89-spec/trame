import type { Route } from '@angular/router';
import { ComparisonPage } from '@trame/web/scheduling/feature-planning';
import { redirectVisitorToOwnSite } from './demo/demo-address';
import { PlanningRoute } from './planning-route';

/** Chargées à la demande, avec la bibliothèque du planning. */
export const planningRoutes: Route[] = [
  {
    path: '',
    pathMatch: 'full',
    canActivate: [redirectVisitorToOwnSite],
    // Le site est dans la requête de l'adresse, que les gardes ignorent par défaut.
    runGuardsAndResolvers: 'paramsOrQueryParamsChange',
    component: PlanningRoute,
  },
  { path: 'comparaison', component: ComparisonPage },
];
