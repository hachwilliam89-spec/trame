import type { ConfigService } from '@nestjs/config';
import type { Database } from '@trame/api/database';
import type { AuthModuleOptions } from '@trame/platform/auth';
import type { Clock } from '@trame/platform/clock';
import type { Env } from '../config/env.schema';
import { demoRequestAuthorizer } from './demo/access/demo-access-policy';
import { accountOrVisitorResolver, demoVisitorResolver } from './demo/access/demo-actor-resolver';
import { PrismaDemoSessions } from './demo/access/prisma-demo-sessions';
import { trameActorResolver } from './trame-actor-resolver';

/**
 * Les comptes Keycloak et, si la démonstration est ouverte, ses visiteurs. Fermée, un cookie de
 * démonstration déjà posé ne donne plus aucun accès.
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
  return {
    resolveActor: accountOrVisitorResolver(accounts, visitors),
    authorizeRequest: demoRequestAuthorizer(demoOrigin),
  };
}
