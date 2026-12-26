import type { Request } from 'express';

/** Utilisateur authentifié à l'origine de la requête. */
export interface Actor {
  readonly userId: string;
  /** Organisation de l'utilisateur : toute donnée lue ou écrite est filtrée dessus. */
  readonly organizationId: string;
  readonly roles: readonly string[];
  /** Échéance vérifiée de la session ; exigée par les connexions longues. */
  readonly expiresAtEpochMilliseconds?: number;
}

/**
 * Retrouve l'utilisateur d'une requête, ou `undefined` s'il n'est pas authentifié.
 * C'est le seul point à remplacer pour brancher un fournisseur d'identité (OIDC, JWT…).
 */
export type ActorResolver = (request: Request) => Actor | undefined | Promise<Actor | undefined>;

/** Jeton d'injection de l'`ActorResolver`. */
export const ACTOR_RESOLVER = Symbol('ACTOR_RESOLVER');

/**
 * Contrôle propre à l'application, appelé après l'authentification et les rôles, sur toute route
 * non publique. `false` refuse la requête (403, journalisé).
 */
export type RequestAuthorizer = (actor: Actor, request: Request) => boolean;

/** Jeton d'injection du `RequestAuthorizer`. */
export const REQUEST_AUTHORIZER = Symbol('REQUEST_AUTHORIZER');

/** En-tête `WWW-Authenticate` d'un refus 401 : comment s'authentifier sur cette route. */
export type AuthenticationChallenge = (request: Request) => string;

/** Jeton d'injection de l'`AuthenticationChallenge`. */
export const AUTHENTICATION_CHALLENGE = Symbol('AUTHENTICATION_CHALLENGE');

/** Requête après passage de `AuthGuard`. */
export interface AuthenticatedRequest extends Request {
  actor?: Actor;
}
