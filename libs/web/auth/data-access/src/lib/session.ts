import { signal } from '@angular/core';

export interface WebIdentity {
  subject: string;
  organizationId: string;
  roles: string[];
}
export interface IdentityDriver {
  initialize(): Promise<boolean>;
  identity(): WebIdentity | undefined;
  accessToken(): Promise<string>;
  login(): Promise<void>;
  /** Part vérifier si la session du compte est encore ouverte, sans jamais montrer de formulaire. */
  reconnect(): Promise<void>;
  logout(): Promise<void>;
  onExpired: () => void;
}
/** Rôle d'un visiteur de la démonstration. L'API reste seule juge de ses droits. */
export const DEMO_VISITOR_ROLE = 'demo-visitor';

export function isDemoVisitor(identity: WebIdentity | undefined): boolean {
  return identity?.roles.includes(DEMO_VISITOR_ROLE) ?? false;
}

export class AuthenticationRequired extends Error {}
export class WebSession {
  readonly identity = signal<WebIdentity | undefined>(undefined);
  readonly status = signal<'loading' | 'anonymous' | 'authenticated' | 'expired' | 'unavailable'>(
    'loading',
  );
  constructor(private readonly driver: IdentityDriver) {
    driver.onExpired = () => this.expire();
  }
  async initialize(): Promise<void> {
    try {
      const authenticated = await this.driver.initialize();
      const identity = authenticated ? this.driver.identity() : undefined;
      this.identity.set(identity);
      this.status.set(identity === undefined ? 'anonymous' : 'authenticated');
    } catch {
      this.identity.set(undefined);
      this.status.set('unavailable');
    }
  }
  /**
   * Ouvre l'application à un visiteur sans compte. L'API ne révèle pas son organisation : le site,
   * propre à chaque démonstration, en tient lieu pour séparer deux scénarios.
   */
  welcomeVisitor(siteId: string): void {
    this.identity.set({
      subject: DEMO_VISITOR_ROLE,
      organizationId: siteId,
      roles: [DEMO_VISITOR_ROLE],
    });
    this.status.set('authenticated');
  }
  /** Le jeton du compte ; aucun pour un visiteur, que son cookie identifie. */
  async token(): Promise<string | undefined> {
    if (this.status() !== 'authenticated') throw new AuthenticationRequired();
    if (isDemoVisitor(this.identity())) return undefined;
    try {
      const token = await this.driver.accessToken();
      const identity = this.driver.identity();
      const current = this.identity();
      if (
        identity === undefined ||
        current === undefined ||
        identity.subject !== current.subject ||
        identity.organizationId !== current.organizationId
      )
        throw new AuthenticationRequired();
      this.identity.set(identity);
      return token;
    } catch {
      this.expire();
      throw new AuthenticationRequired();
    }
  }
  expire(): void {
    this.identity.set(undefined);
    this.status.set('expired');
  }
  login(): Promise<void> {
    return this.driver.login();
  }
  /** Vrai si la page part vers le service d'identification ; faux s'il ne répond pas. */
  async reconnect(): Promise<boolean> {
    try {
      await this.driver.reconnect();
      return true;
    } catch {
      // Un visiteur garde sa démonstration : elle ne dépend pas de ce service.
      if (!isDemoVisitor(this.identity())) this.status.set('unavailable');
      return false;
    }
  }
  logout(): Promise<void> {
    return this.driver.logout();
  }
}
