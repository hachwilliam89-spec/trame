import { Logger, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Database } from '@trame/api/database';
import { CLOCK, type Clock } from '@trame/platform/clock';
import { describeForLog } from '@trame/platform/problem-details';
import type { Provider } from 'oidc-provider';
import type { Env } from '../../../../config/env.schema';
import { PrismaDemoSessions } from '../../access/prisma-demo-sessions';
import { AssistantAuthorizationController } from './assistant-authorization.controller';
import { AssistantAuthorizations } from './assistant-authorizations';
import { createAuthorizationServer } from './authorization-server';
import { OAuthController } from './oauth.controller';

/** Démonstration fermée : aucune demande ne peut commencer, donc aucune n'est trouvée. */
const CLOSED_ORIGIN = 'https://demonstration-fermee.invalid';
const LOGGED_CLIENT_ID_LENGTH = 200;

/** Serveur d'autorisation des assistants, et page où le visiteur décide (ADR-0046). */
@Module({
  controllers: [OAuthController, AssistantAuthorizationController],
  providers: [
    {
      provide: AssistantAuthorizations,
      inject: [ConfigService, Database, CLOCK],
      useFactory: (config: ConfigService<Env, true>, database: Database, clock: Clock) => {
        const origin = config.get('DEMO_ORIGIN', { infer: true }) ?? CLOSED_ORIGIN;
        const sessions = new PrismaDemoSessions(database);
        const server = createAuthorizationServer({ origin, database, sessions, clock });
        logProblems(server);
        return new AssistantAuthorizations(server, origin);
      },
    },
  ],
  exports: [AssistantAuthorizations],
})
export class AssistantAuthorizationModule {}

/** L'identifiant d'une application est une adresse publique : il dit laquelle manque à la liste. */
function logProblems(server: Provider): void {
  const logger = new Logger('AuthorizationServer');
  server.on('authorization.error', (ctx, error) => {
    const clientId = String(ctx.query['client_id'] ?? '').slice(0, LOGGED_CLIENT_ID_LENGTH);
    logger.warn({ event: 'assistant_authorization_failed', reason: error.error, clientId });
  });
  server.on('grant.error', (_ctx, error) => {
    logger.warn({ event: 'assistant_token_refused', reason: error.error });
  });
  server.on('server_error', (_ctx, error) => logger.error(describeForLog(error)));
}
