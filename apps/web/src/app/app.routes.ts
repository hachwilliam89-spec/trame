import type { Route } from '@angular/router';
import { redirectVisitorToPlanning } from './demo/demo-address';
import { redirectAccountHome } from './space/account-home';
import { DiagnosticPage } from '@trame/web/scheduling/feature-diagnostic';

export const appRoutes: Route[] = [
  {
    path: '',
    pathMatch: 'full',
    // Sans session, la coque montre l'accueil à la place de la page.
    component: DiagnosticPage,
    canActivate: [redirectVisitorToPlanning, redirectAccountHome],
  },
  { path: 'diagnostic', component: DiagnosticPage, canActivate: [redirectVisitorToPlanning] },
  {
    path: 'planning',
    loadChildren: () => import('./planning.routes').then((module) => module.planningRoutes),
  },
  {
    path: 'mentions-legales',
    loadComponent: () => import('./legal/legal-page').then((module) => module.LegalPage),
  },
  {
    path: 'autoriser',
    loadChildren: () =>
      import('./authorization/authorization.routes').then((module) => module.authorizationRoutes),
  },
  { path: '**', redirectTo: '' },
];
