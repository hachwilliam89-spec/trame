import type { Actor, ActorResolver } from '@trame/platform/auth';
import type { Clock } from '@trame/platform/clock';
import { type DemoSessions, isActive } from '../access/demo-sessions';
import type { AssistantAuthorizations } from './authorization/assistant-authorizations';

/** Son seul rôle : aucune route de l'application, hors du serveur MCP, ne l'accepte. */
export const ASSISTANT_ROLE = 'demo-assistant';

const BEARER = /^Bearer ([A-Za-z0-9_-]{20,100})$/i;

/** Reconnaît un assistant à son jeton. L'organisation vient de la session de démonstration. */
export function assistantResolver(
  authorizations: AssistantAuthorizations,
  sessions: DemoSessions,
  clock: Clock,
): ActorResolver {
  return async (request): Promise<Actor | undefined> => {
    const token = BEARER.exec(request.headers.authorization ?? '')?.[1];
    const sessionId = token === undefined ? undefined : await authorizations.findSessionId(token);
    const session = sessionId === undefined ? undefined : await sessions.findById(sessionId);
    if (session === undefined || !isActive(session, clock.now())) {
      return undefined;
    }
    return {
      userId: session.id,
      organizationId: session.organizationId,
      roles: [ASSISTANT_ROLE],
      expiresAtEpochMilliseconds: session.expiresAt.epochMilliseconds,
    };
  };
}
