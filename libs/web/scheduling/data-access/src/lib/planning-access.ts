import { isDemoVisitor, type WebIdentity } from '@trame/web/auth/data-access';

export function planningAccountScope(identity: WebIdentity | undefined): string | undefined {
  if (identity === undefined) return undefined;
  return JSON.stringify([identity.organizationId, identity.subject]);
}

/** Un visiteur gère le planning de son propre entrepôt de démonstration (US-021). */
export function canManagePlanning(identity: WebIdentity | undefined): boolean {
  if (isDemoVisitor(identity)) return true;
  return identity?.roles.some((role) => role === 'admin' || role === 'manager') ?? false;
}
