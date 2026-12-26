import type { Database } from '@trame/api/database';
import type { Clock } from '@trame/platform/clock';
import { generateKeyPairSync } from 'node:crypto';
import {
  type Account,
  type AdapterFactory,
  type ClientMetadata,
  type Configuration,
  errors,
  type JWK,
  type KoaContextWithOIDC,
  Provider,
} from 'oidc-provider';
import { type DemoSessions, isActive } from '../../access/demo-sessions';
import { ASSISTANT_SCOPES, AUTHORIZATIONS_PATH, issuerOf, mcpUrlOf } from '../assistant-addresses';
import { ASSISTANT_APPLICATIONS, type AssistantApplication } from './assistant-applications';
import { ForgottenSessions } from './forgotten-sessions';
import { PrismaAuthorizationRecords } from './prisma-authorization-records';

/** Pages de Trame où mène une demande qui ne peut pas continuer. */
const REFUSED_PAGE = '/autoriser/refusee';
const EXPIRED_PAGE = '/autoriser/expiree';
const UNAVAILABLE_PAGE = '/autoriser/indisponible';

const MINUTE = 60;
const HOUR = 60 * MINUTE;
/** Au-delà des 24 heures d'une démonstration : c'est elle qui met fin à l'accès. */
const LONGER_THAN_A_DEMO = 25 * HOUR;
/** Le temps d'ouvrir une démonstration, puis de décider. */
const REQUEST_LIFETIME = 15 * MINUTE;

const SIGNATURE = 'ES256';

export interface AuthorizationServerDependencies {
  origin: string;
  database: Database;
  sessions: DemoSessions;
  clock: Clock;
}

/** Serveur d'autorisation de Trame. Le protocole est l'affaire de `oidc-provider` (ADR-0046). */
export function createAuthorizationServer(dependencies: AuthorizationServerDependencies): Provider {
  const { origin } = dependencies;
  const server = new Provider(issuerOf(origin), {
    ...protocolOf(origin),
    ...lifetimes(),
    adapter: recordsOf(dependencies),
    clients: ASSISTANT_APPLICATIONS.map(toClient),
    findAccount: findDemo(dependencies),
    interactions: { url: (_ctx, request) => `${AUTHORIZATIONS_PATH}/${request.uid}` },
    jwks: { keys: [unusedSigningKey()] },
    renderError: showErrorPage,
  });
  // L'origine publique est écrite dans chaque requête par `AssistantAuthorizations`.
  server.proxy = true;
  return server;
}

function protocolOf(origin: string): Configuration {
  const resource = mcpUrlOf(origin);
  const cookie = {
    httpOnly: true,
    sameSite: 'lax',
    // Sur un poste de développement, Trame est en HTTP : la bibliothèque y refuse `Secure`.
    secure: origin.startsWith('https:'),
  } as const;
  return {
    scopes: [],
    responseTypes: ['code'],
    clientAuthMethods: ['none'],
    pkce: { required: () => true },
    allowOmittingSingleRegisteredRedirectUri: false,
    cookies: { long: cookie, short: cookie },
    features: {
      devInteractions: { enabled: false },
      userinfo: { enabled: false },
      rpInitiatedLogout: { enabled: false },
      pushedAuthorizationRequests: { enabled: false },
      dPoP: { enabled: false },
      revocation: { enabled: true },
      // Annonce l'identification par document, sans jamais aller en lire un : la liste est fermée.
      clientIdMetadataDocument: {
        enabled: true,
        ack: 'draft-03',
        allowFetch: () => Promise.resolve(false),
      },
      resourceIndicators: {
        enabled: true,
        defaultResource: () => resource,
        useGrantedResource: () => true,
        getResourceServerInfo: (_ctx, requested) => {
          if (requested !== resource) {
            throw new errors.InvalidTarget();
          }
          const scope = ASSISTANT_SCOPES.join(' ');
          return { scope, audience: resource, accessTokenFormat: 'opaque' };
        },
      },
    },
  };
}

function lifetimes(): Configuration {
  return {
    ttl: {
      Interaction: REQUEST_LIFETIME,
      Session: REQUEST_LIFETIME,
      AuthorizationCode: MINUTE,
      AccessToken: HOUR,
      RefreshToken: LONGER_THAN_A_DEMO,
      Grant: LONGER_THAN_A_DEMO,
    },
    issueRefreshToken: () => Promise.resolve(true),
    rotateRefreshToken: true,
    expiresWithSession: () => Promise.resolve(false),
  };
}

function recordsOf({ database, clock }: AuthorizationServerDependencies): AdapterFactory {
  return (kind) =>
    kind === 'Session'
      ? new ForgottenSessions()
      : new PrismaAuthorizationRecords(database, clock, kind);
}

/** Relue à chaque échange : une démonstration terminée ne renouvelle plus aucun accès. */
function findDemo({ sessions, clock }: AuthorizationServerDependencies) {
  return async (_ctx: KoaContextWithOIDC, sessionId: string): Promise<Account | undefined> => {
    const session = await sessions.findById(sessionId);
    if (session === undefined || !isActive(session, clock.now())) {
      return undefined;
    }
    return { accountId: session.id, claims: () => ({ sub: session.id }) };
  };
}

function toClient({ clientId, name, kind, returnUrls }: AssistantApplication): ClientMetadata {
  return {
    client_id: clientId,
    client_name: name,
    application_type: kind,
    redirect_uris: [...returnUrls],
    response_types: ['code'],
    grant_types: ['authorization_code', 'refresh_token'],
    token_endpoint_auth_method: 'none',
    id_token_signed_response_alg: SIGNATURE,
  };
}

/** La bibliothèque en exige une pour des jetons d'identité que Trame ne délivre jamais. */
function unusedSigningKey(): JWK {
  const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  return { ...privateKey.export({ format: 'jwk' }), alg: SIGNATURE, use: 'sig' } as JWK;
}

/** Appelée seulement quand renvoyer le visiteur vers l'application serait dangereux ou impossible. */
function showErrorPage(ctx: KoaContextWithOIDC, _out: unknown, error: Error): void {
  ctx.status = 303;
  ctx.redirect(pageFor(error));
}

function pageFor(error: Error): string {
  if (error instanceof errors.SessionNotFound) return EXPIRED_PAGE;
  // Toute autre erreur que celles du protocole est une panne de Trame.
  return error instanceof errors.OIDCProviderError ? REFUSED_PAGE : UNAVAILABLE_PAGE;
}
