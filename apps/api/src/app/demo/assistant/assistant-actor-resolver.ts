import type { Actor, ActorResolver } from '@trame/platform/auth';
import type { Clock } from '@trame/platform/clock';
import { isActive } from '../access/demo-sessions';
import { assistantKeyHashOf } from './assistant-key';
import type { AssistantKeys } from './assistant-keys';

/** Son seul rôle : aucune route de l'application, hors du serveur MCP, ne l'accepte. */
export const ASSISTANT_ROLE = 'demo-assistant';

/** Reconnaît un assistant à sa clé. L'organisation vient de la session de démonstration. */
export function assistantResolver(keys: AssistantKeys, clock: Clock): ActorResolver {
  return async (request): Promise<Actor | undefined> => {
    const keyHash = assistantKeyHashOf(request.headers.authorization);
    if (keyHash === undefined) {
      return undefined;
    }
    const session = await keys.findSessionByKey(keyHash);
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
