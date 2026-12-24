import type { Actor, ActorResolver } from '@trame/platform/auth';
import type { Clock } from '@trame/platform/clock';
import { roleV1 } from '@trame/shared/contracts';
import { readSessionCookie } from './demo-session-cookie';
import { type DemoSessions, isActive } from './demo-sessions';
import { sha256Hex } from './session-token';

/** Absent des rôles connus de Keycloak : aucun jeton de connexion ne peut le porter. */
export const DEMO_VISITOR_ROLE = 'demo-visitor';

/** Reconnaît un visiteur à son cookie. L'organisation vient de la session enregistrée. */
export function demoVisitorResolver(sessions: DemoSessions, clock: Clock): ActorResolver {
  return async (request): Promise<Actor | undefined> => {
    const token = readSessionCookie(request);
    if (token === undefined) {
      return undefined;
    }
    const session = await sessions.findByToken(sha256Hex(token));
    if (session === undefined || !isActive(session, clock.now())) {
      return undefined;
    }
    return {
      userId: session.id,
      organizationId: session.organizationId,
      roles: [roleV1.enum.manager, DEMO_VISITOR_ROLE],
      expiresAtEpochMilliseconds: session.expiresAt.epochMilliseconds,
    };
  };
}

/**
 * Une requête qui présente un jeton de connexion est jugée sur lui seul : refusé, il ne se rabat
 * jamais sur la démonstration.
 */
export function accountOrVisitorResolver(
  accounts: ActorResolver,
  visitors: ActorResolver,
): ActorResolver {
  return (request) =>
    request.headers.authorization === undefined ? visitors(request) : accounts(request);
}
