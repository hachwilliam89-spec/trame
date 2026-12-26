import {
  Controller,
  ForbiddenException,
  Get,
  Header,
  HttpCode,
  Logger,
  Param,
  Post,
  Redirect,
  Req,
  Res,
  UseInterceptors,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { type Actor, CurrentActor, Public, RequireRoles } from '@trame/platform/auth';
import { ErrorMappingInterceptor } from '@trame/platform/problem-details';
import type {
  AssistantAuthorizationDecisionV1,
  AssistantAuthorizationV1,
} from '@trame/shared/contracts';
import type { Request, Response } from 'express';
import type { Env } from '../../../../config/env.schema';
import { comesFrom } from '../../access/demo-access-policy';
import { DEMO_VISITOR_ROLE } from '../../access/demo-actor-resolver';
import {
  AssistantAuthorizations,
  AuthorizationRequestNotFoundError,
} from './assistant-authorizations';

/** Demande d'un assistant, montrée au visiteur puis acceptée ou refusée par lui (ADR-0046). */
@Controller('assistant-authorizations/:authorizationId')
@UseInterceptors(
  new ErrorMappingInterceptor([{ error: AuthorizationRequestNotFoundError, status: 404 }]),
)
export class AssistantAuthorizationController {
  private readonly logger = new Logger(AssistantAuthorizationController.name);

  constructor(
    private readonly authorizations: AssistantAuthorizations,
    private readonly config: ConfigService<Env, true>,
  ) {}

  /** Première étape du navigateur : le cookie de la demande n'est valable que sous cette adresse. */
  @Get()
  @Public()
  @Redirect()
  open(@Param('authorizationId') authorizationId: string): { url: string } {
    return { url: `/autoriser/${encodeURIComponent(authorizationId)}` };
  }

  @Get('request')
  @Public()
  @Header('Cache-Control', 'no-store')
  describe(
    @Param('authorizationId') authorizationId: string,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AssistantAuthorizationV1> {
    return this.authorizations.describe({ authorizationId, request, response });
  }

  @Post('approval')
  @RequireRoles(DEMO_VISITOR_ROLE)
  @HttpCode(200)
  async approve(
    @Param('authorizationId') authorizationId: string,
    @CurrentActor() actor: Actor,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AssistantAuthorizationDecisionV1> {
    const exchange = { authorizationId, request, response };
    const returnUrl = await this.authorizations.approve(exchange, actor.userId);
    this.logger.log({ event: 'assistant_authorized' });
    return { returnUrl };
  }

  /** Ouvert à tous : on peut refuser sans avoir de démonstration. */
  @Post('refusal')
  @Public()
  @HttpCode(200)
  async refuse(
    @Param('authorizationId') authorizationId: string,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AssistantAuthorizationDecisionV1> {
    if (!comesFrom(this.config.get('DEMO_ORIGIN', { infer: true }) ?? '', request)) {
      throw new ForbiddenException();
    }
    const exchange = { authorizationId, request, response };
    const returnUrl = await this.authorizations.refuse(exchange);
    this.logger.log({ event: 'assistant_refused' });
    return { returnUrl };
  }
}
