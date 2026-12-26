import { inject } from '@angular/core';
import { type CanActivateFn, Router } from '@angular/router';
import { WebSession } from '@trame/web/auth/data-access';
import { canManagePlanning } from '@trame/web/scheduling/data-access';

/** Sans page demandée, un manager arrive sur le planning ; un employé n'y a pas accès. */
export const redirectAccountHome: CanActivateFn = () => {
  const identity = inject(WebSession).identity();
  if (identity === undefined) return true;
  const address = canManagePlanning(identity) ? '/planning' : '/diagnostic';
  return inject(Router).parseUrl(address);
};
