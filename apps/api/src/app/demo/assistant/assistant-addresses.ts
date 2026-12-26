import { MCP_PATH } from '../access/demo-access-policy';

/** Le seul droit d'un assistant : lire la démonstration. */
export const READ_SCOPE = 'demo:read';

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
  return `Bearer resource_metadata="${origin}${RESOURCE_METADATA_PATH}", scope="${READ_SCOPE}"`;
}
