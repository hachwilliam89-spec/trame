import Keycloak from 'keycloak-js';
import * as z from 'zod';
import type { IdentityDriver, WebIdentity } from './session';

export const webConfiguration = z.object({
  apiBasePath: z.literal('/api/v1'),
  authServerUrl: z.url(),
  realm: z.string().regex(/^[a-zA-Z0-9_-]+$/),
  clientId: z.string().min(1).max(120),
  /** Vrai si l'API ouvre la démonstration (`DEMO_ORIGIN`) : l'accueil propose alors d'y entrer. */
  isDemoOpen: z.boolean().default(false),
});
export type WebConfiguration = z.infer<typeof webConfiguration>;
const identityClaims = z.object({
  sub: z.string().min(1),
  organization_id: z.uuid(),
  roles: z.array(z.string()),
});

/** Au-delà, l'accueil dit que la connexion est indisponible. */
const REACHABILITY_TIMEOUT_MS = 5_000;

/** Le SDK gère state, nonce, vérificateur PKCE et jetons ; le front ne les persiste pas. */
export class KeycloakDriver implements IdentityDriver {
  onExpired: () => void = () => undefined;
  private readonly keycloak: Keycloak;
  constructor(
    private readonly configuration: WebConfiguration,
    private readonly redirectUri: string,
  ) {
    this.keycloak = new Keycloak({
      url: configuration.authServerUrl,
      realm: configuration.realm,
      clientId: configuration.clientId,
    });
    this.keycloak.onTokenExpired = () => this.onExpired();
    this.keycloak.onAuthLogout = () => this.onExpired();
  }
  initialize(): Promise<boolean> {
    return this.keycloak.init({
      pkceMethod: 'S256',
      flow: 'standard',
      responseMode: 'fragment',
      checkLoginIframe: false,
    });
  }
  identity(): WebIdentity | undefined {
    const claims = identityClaims.safeParse(this.keycloak.tokenParsed);
    if (!claims.success) return undefined;
    return {
      subject: claims.data.sub,
      organizationId: claims.data.organization_id,
      roles: claims.data.roles,
    };
  }
  async accessToken(): Promise<string> {
    await this.keycloak.updateToken(10);
    const token = this.keycloak.token;
    if (token === undefined) throw new Error('Session absente');
    return token;
  }
  login(): Promise<void> {
    return this.keycloak.login({ redirectUri: this.redirectUri });
  }
  async reconnect(): Promise<void> {
    await this.assertReachable();
    const address = await this.keycloak.createLoginUrl({
      prompt: 'none',
      redirectUri: this.redirectUri,
    });
    // `login()` ajouterait une page à l'historique : « Précédent » relancerait la redirection.
    location.replace(address);
  }
  logout(): Promise<void> {
    return this.keycloak.logout({ redirectUri: this.redirectUri, logoutMethod: 'POST' });
  }
  /** Une redirection vers un service arrêté laisserait la personne sur une erreur du navigateur. */
  private async assertReachable(): Promise<void> {
    const { authServerUrl, realm } = this.configuration;
    const response = await fetch(
      `${authServerUrl.replace(/\/$/, '')}/realms/${realm}/.well-known/openid-configuration`,
      { cache: 'no-store', signal: AbortSignal.timeout(REACHABILITY_TIMEOUT_MS) },
    );
    if (!response.ok) throw new Error('Service d’identification indisponible');
  }
}

export async function loadWebConfiguration(): Promise<WebConfiguration> {
  const response = await fetch('/config.json', { cache: 'no-store' });
  if (!response.ok) throw new Error('Configuration indisponible');
  const configuration = webConfiguration.parse(await response.json());
  const authority = new URL(configuration.authServerUrl);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(authority.hostname);
  if (
    authority.username ||
    authority.password ||
    authority.search ||
    authority.hash ||
    (authority.protocol !== 'https:' && !(authority.protocol === 'http:' && local))
  ) {
    throw new Error('Configuration invalide');
  }
  return configuration;
}
