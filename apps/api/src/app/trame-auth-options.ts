import type { ConfigService } from '@nestjs/config';
import type { Database } from '@trame/api/database';
import type { AuthModuleOptions } from '@trame/platform/auth';
import type { Clock } from '@trame/platform/clock';
import type { Env } from '../config/env.schema';
import { demoRequestAuthorizer, isMcpRequest } from './demo/access/demo-access-policy';
import { accountOrVisitorResolver, demoVisitorResolver } from './demo/access/demo-actor-resolver';
import { PrismaDemoSessions } from './demo/access/prisma-demo-sessions';
import { assistantResolver } from './demo/assistant/assistant-actor-resolver';
import { PrismaAssistantKeys } from './demo/assistant/prisma-assistant-keys';
import { trameActorResolver } from './trame-actor-resolver';

/**
 * Les comptes Keycloak et, si la démonstration est ouverte, ses visiteurs et leurs assistants.
 * Fermée, un cookie ou une clé de démonstration ne donne plus aucun accès.
 * La route choisit qui peut répondre : une clé d'assistant n'est lue que par le serveur MCP, qui
 * ne reconnaît ni cookie ni compte.
 */
export function trameAuthOptions(
  config: ConfigService<Env, true>,
  clock: Clock,
  database: Database,
): AuthModuleOptions {
  const accounts = trameActorResolver(config, clock);
  const demoOrigin = config.get('DEMO_ORIGIN', { infer: true });
  if (demoOrigin === undefined) {
    return { resolveActor: accounts };
  }
  const visitors = demoVisitorResolver(new PrismaDemoSessions(database), clock);
  const accountsOrVisitors = accountOrVisitorResolver(accounts, visitors);
  const assistants = assistantResolver(new PrismaAssistantKeys(database), clock);
  return {
    resolveActor: (request) =>
      isMcpRequest(request) ? assistants(request) : accountsOrVisitors(request),
    authorizeRequest: demoRequestAuthorizer(demoOrigin),
  };
}
