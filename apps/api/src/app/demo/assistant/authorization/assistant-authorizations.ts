import type { AssistantAuthorizationV1 } from '@trame/shared/contracts';
import type { Request, Response } from 'express';
import { errors, type InteractionResults, type Provider } from 'oidc-provider';
import {
  ASSISTANT_SCOPES,
  asksToPropose,
  mcpUrlOf,
  OAUTH_PATH,
  PROPOSE_SCOPE,
  READ_SCOPE,
} from '../assistant-addresses';
import { applicationOf } from './assistant-applications';

/** Demande inconnue, trop ancienne, ou commencée dans un autre navigateur. */
export class AuthorizationRequestNotFoundError extends Error {
  constructor() {
    super('Cette demande d’autorisation a expiré ou n’existe pas.');
    this.name = 'AuthorizationRequestNotFoundError';
  }
}

export interface AuthorizationExchange {
  authorizationId: string;
  request: Request;
  response: Response;
}

/** Ce qu'ouvre un jeton. */
export interface AssistantAccess {
  sessionId: string;
  canPropose: boolean;
}

/** Demandes des assistants, décisions du visiteur, et accès qui en résultent. */
export class AssistantAuthorizations {
  private readonly answer: ReturnType<Provider['callback']>;

  constructor(
    private readonly server: Provider,
    private readonly origin: string,
  ) {
    this.answer = server.callback();
  }

  /** Répond à une requête d'OAuth, sous l'adresse publique de Trame et non celle du conteneur. */
  async handle(request: Request, response: Response): Promise<void> {
    const { host, protocol } = new URL(this.origin);
    request.headers['x-forwarded-host'] = host;
    request.headers['x-forwarded-proto'] = protocol.replace(':', '');
    request.url = request.url.slice(OAUTH_PATH.length);
    await this.answer(request, response);
  }

  /** @throws AuthorizationRequestNotFoundError */
  async describe(exchange: AuthorizationExchange): Promise<AssistantAuthorizationV1> {
    const { params } = await this.pending(exchange);
    const application = applicationOf(params['client_id']);
    if (application === undefined) {
      throw new AuthorizationRequestNotFoundError();
    }
    return {
      applicationName: application.name,
      returnHost: new URL(String(params['redirect_uri'])).hostname,
      isLocalProgram: application.kind === 'native',
      canPropose: asksToPropose(params['scope']),
    };
  }

  /**
   * @returns l'adresse où le navigateur continue.
   * @throws AuthorizationRequestNotFoundError
   */
  async approve(exchange: AuthorizationExchange, sessionId: string): Promise<string> {
    const { params } = await this.pending(exchange);
    const grant = new this.server.Grant({
      accountId: sessionId,
      clientId: String(params['client_id']),
    });
    // Seulement ce que la page a montré au visiteur.
    const scopes = asksToPropose(params['scope']) ? ASSISTANT_SCOPES : [READ_SCOPE];
    grant.addResourceScope(mcpUrlOf(this.origin), scopes.join(' '));
    const grantId = await grant.save();
    return this.conclude(exchange, {
      login: { accountId: sessionId, remember: false },
      consent: { grantId },
    });
  }

  /**
   * @returns l'adresse où le navigateur continue.
   * @throws AuthorizationRequestNotFoundError
   */
  async refuse(exchange: AuthorizationExchange): Promise<string> {
    await this.pending(exchange);
    return this.conclude(exchange, {
      error: 'access_denied',
      error_description: 'Le visiteur a refusé.',
    });
  }

  /** L'accès que donne un jeton encore valable, délivré pour ce serveur MCP. */
  async findAccess(token: string): Promise<AssistantAccess | undefined> {
    const accessToken = await this.server.AccessToken.find(token);
    if (accessToken?.aud !== mcpUrlOf(this.origin)) {
      return undefined;
    }
    return {
      sessionId: accessToken.accountId,
      canPropose: accessToken.scopes.has(PROPOSE_SCOPE),
    };
  }

  private conclude(
    { request, response }: AuthorizationExchange,
    result: InteractionResults,
  ): Promise<string> {
    return this.server.interactionResult(request, response, result);
  }

  /** Le cookie posé au début de la demande la relie à ce navigateur. */
  private async pending({ authorizationId, request, response }: AuthorizationExchange) {
    try {
      const interaction = await this.server.interactionDetails(request, response);
      if (interaction.uid === authorizationId) {
        return interaction;
      }
    } catch (error) {
      if (!(error instanceof errors.SessionNotFound)) {
        throw error;
      }
    }
    throw new AuthorizationRequestNotFoundError();
  }
}
