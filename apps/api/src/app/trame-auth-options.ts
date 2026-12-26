import type { ConfigService } from '@nestjs/config';
import type { Database } from '@trame/api/database';
import type { AuthModuleOptions } from '@trame/platform/auth';
import type { Clock } from '@trame/platform/clock';
import type { Env } from '../config/env.schema';
import { demoRequestAuthorizer, isMcpRequest } from './demo/access/demo-access-policy';
import { accountOrVisitorResolver, demoVisitorResolver } from './demo/access/demo-actor-resolver';
import { PrismaDemoSessions } from './demo/access/prisma-demo-sessions';
import { assistantResolver } from './demo/assistant/assistant-actor-resolver';
import { assistantChallenge } from './demo/assistant/assistant-addresses';
import type { AssistantAuthorizations } from './demo/assistant/authorization/assistant-authorizations';
import { trameActorResolver } from './trame-actor-resolver';

/**
 * Les comptes Keycloak et, si la démonstration est ouverte, ses visiteurs et leurs assistants.
 * Fermée, un cookie ou un jeton de démonstration ne donne plus aucun accès.
 * La route choisit qui peut répondre : le jeton d'un assistant n'est lu que par le serveur MCP, qui
 * ne reconnaît ni cookie ni compte.
 */
export function trameAuthOptions(
  config: ConfigService<Env, true>,
  clock: Clock,
  database: Database,
  authorizations: AssistantAuthorizations,
): AuthModuleOptions {
  const accounts = trameActorResolver(config, clock);
  const demoOrigin = config.get('DEMO_ORIGIN', { infer: true });
  if (demoOrigin === undefined) {
    return { resolveActor: accounts };
  }
  const sessions = new PrismaDemoSessions(database);
  const visitors = demoVisitorResolver(sessions, clock);
  const accountsOrVisitors = accountOrVisitorResolver(accounts, visitors);
  const assistants = assistantResolver(authorizations, sessions, clock);
  return {
    resolveActor: (request) =>
      isMcpRequest(request) ? assistants(request) : accountsOrVisitors(request),
    authorizeRequest: demoRequestAuthorizer(demoOrigin),
    challenge: (request) => (isMcpRequest(request) ? assistantChallenge(demoOrigin) : 'Bearer'),
  };
}
