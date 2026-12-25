import type { Route } from '@angular/router';
import { redirectVisitorToOwnSite, redirectVisitorToPlanning } from './demo/demo-address';
import { DiagnosticPage } from '@trame/web/scheduling/feature-diagnostic';

export const appRoutes: Route[] = [
  {
    path: '',
    pathMatch: 'full',
    component: DiagnosticPage,
    canActivate: [redirectVisitorToPlanning],
  },
  {
    path: 'planning/comparaison',
    loadComponent: () =>
      import('@trame/web/scheduling/feature-planning').then((module) => module.ComparisonPage),
  },
  {
    path: 'planning',
    canActivate: [redirectVisitorToOwnSite],
    // Le site est dans la requête de l'adresse, que les gardes ignorent par défaut.
    runGuardsAndResolvers: 'paramsOrQueryParamsChange',
    loadComponent: () =>
      import('@trame/web/scheduling/feature-planning').then((module) => module.PlanningPage),
  },
  {
    path: 'mentions-legales',
    loadComponent: () => import('./legal/legal-page').then((module) => module.LegalPage),
  },
  { path: '**', redirectTo: '' },
];
