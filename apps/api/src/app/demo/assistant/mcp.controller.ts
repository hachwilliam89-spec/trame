import { toNodeHandler } from '@modelcontextprotocol/node';
import { type McpHttpHandler, createMcpHandler } from '@modelcontextprotocol/server';
import { All, Controller, Logger, type OnApplicationShutdown, Req, Res } from '@nestjs/common';
import { type Actor, CurrentActor, RequireRoles } from '@trame/platform/auth';
import { describeForLog } from '@trame/platform/problem-details';
import type { Request, Response } from 'express';
import { ASSISTANT_ROLE, PROPOSER_ROLE } from './assistant-actor-resolver';
import { PROPOSE_SCOPE } from './assistant-addresses';
import { type AssistantAccess } from './authorization/assistant-authorizations';
import { AssistantServerFactory } from './assistant-server.factory';

/**
 * Serveur MCP de la démonstration (ADR-0046). Sans état : chaque requête porte son jeton et reçoit
 * une réponse complète. Le protocole, ses versions et ses erreurs sont l'affaire du SDK officiel.
 */
@Controller('mcp')
@RequireRoles(ASSISTANT_ROLE)
export class McpController implements OnApplicationShutdown {
  private readonly logger = new Logger(McpController.name);
  private readonly mcp: McpHttpHandler;
  private readonly handle: ReturnType<typeof toNodeHandler>;

  constructor(servers: AssistantServerFactory) {
    const onerror = (error: Error): void => this.logger.warn(describeForLog(error));
    this.mcp = createMcpHandler(({ authInfo }) => servers.create(accessOf(authInfo)), {
      responseMode: 'json',
      // Rien ne change sans que l'assistant le demande : aucune connexion n'est gardée ouverte.
      maxSubscriptions: 0,
      logger: {},
      onerror,
    });
    this.handle = toNodeHandler(this.mcp, { onerror });
  }

  @All()
  async serve(
    @CurrentActor() actor: Actor,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    response.setHeader('Cache-Control', 'no-store');
    // `AuthGuard` a déjà vérifié le jeton : le SDK ne reçoit que la démonstration qu'elle ouvre.
    const scopes = actor.roles.includes(PROPOSER_ROLE) ? [PROPOSE_SCOPE] : [];
    const authenticated = Object.assign(request, {
      auth: { token: '', clientId: actor.userId, scopes },
    });
    await this.handle(authenticated, response, request.body);
  }

  async onApplicationShutdown(): Promise<void> {
    await this.mcp.close();
  }
}

function accessOf(authInfo: { clientId: string; scopes: string[] } | undefined): AssistantAccess {
  if (authInfo === undefined) {
    throw new Error('Requête MCP reçue sans authentification.');
  }
  return {
    sessionId: authInfo.clientId,
    canPropose: authInfo.scopes.includes(PROPOSE_SCOPE),
  };
}
