/** Application admise à demander l'accès. Son nom vient de Trame, pas de ce qu'elle déclare. */
export interface AssistantApplication {
  /** Adresse du document qui décrit l'application : MCP en fait son identifiant. */
  clientId: string;
  name: string;
  kind: 'web' | 'native';
  returnUrls: readonly string[];
}

/**
 * Liste fermée : l'API n'a pas accès à Internet et ne va lire aucun de ces documents. Une adresse de
 * retour recopiée ici empêche une autre application de recevoir l'accès sous le même identifiant.
 */
export const ASSISTANT_APPLICATIONS: readonly AssistantApplication[] = [
  {
    // claude.ai, ses applications d'ordinateur et de téléphone.
    clientId: 'https://claude.ai/oauth/mcp-oauth-client-metadata',
    name: 'Claude',
    kind: 'web',
    returnUrls: ['https://claude.ai/api/mcp/auth_callback'],
  },
  {
    // Le port change à chaque connexion : la RFC 8252 demande de ne pas en tenir compte.
    clientId: 'https://claude.ai/oauth/claude-code-client-metadata',
    name: 'Claude Code',
    kind: 'native',
    returnUrls: ['http://localhost/callback', 'http://127.0.0.1/callback'],
  },
];

export function applicationOf(clientId: unknown): AssistantApplication | undefined {
  return ASSISTANT_APPLICATIONS.find((application) => application.clientId === clientId);
}
