import type { Route } from '@angular/router';
import { redirectVisitorToPlanning } from './demo/demo-address';
import { DiagnosticPage } from '@trame/web/scheduling/feature-diagnostic';

export const appRoutes: Route[] = [
  {
    path: '',
    pathMatch: 'full',
    component: DiagnosticPage,
    canActivate: [redirectVisitorToPlanning],
  },
  {
    path: 'planning',
    loadChildren: () => import('./planning.routes').then((module) => module.planningRoutes),
  },
  {
    path: 'mentions-legales',
    loadComponent: () => import('./legal/legal-page').then((module) => module.LegalPage),
  },
  { path: '**', redirectTo: '' },
];
