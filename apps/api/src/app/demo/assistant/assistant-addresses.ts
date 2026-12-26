import { MCP_PATH } from '../access/demo-access-policy';

/** Droit de lire la démonstration, que tout accès comprend. */
export const READ_SCOPE = 'demo:read';

/** Droit de proposer un changement, que seul le visiteur peut appliquer. */
export const PROPOSE_SCOPE = 'demo:propose';

export const ASSISTANT_SCOPES = [READ_SCOPE, PROPOSE_SCOPE];

/** Un accès demandé sans le dire ne donne que la lecture. */
export function asksToPropose(scope: unknown): boolean {
  return typeof scope === 'string' && scope.split(' ').includes(PROPOSE_SCOPE);
}

/** Serveur d'autorisation : tout ce qu'OAuth définit se trouve sous ce chemin. */
export const OAUTH_PATH = '/api/v1/oauth';

/** Chaque demande y a son adresse ; le cookie qui la suit n'est envoyé que là. */
export const AUTHORIZATIONS_PATH = '/api/v1/assistant-authorizations';

/** Adresse imposée par la RFC 9728, relayée par nginx vers la route qui suit. */
const RESOURCE_METADATA_PATH = `/.well-known/oauth-protected-resource${MCP_PATH}`;

export function mcpUrlOf(origin: string): string {
  return `${origin}${MCP_PATH}`;
}

export function issuerOf(origin: string): string {
  return `${origin}${OAUTH_PATH}`;
}

/** En-tête d'un refus : il dit à l'assistant où apprendre à se connecter. */
export function assistantChallenge(origin: string): string {
  return `Bearer resource_metadata="${origin}${RESOURCE_METADATA_PATH}", scope="${ASSISTANT_SCOPES.join(' ')}"`;
}
