import {
  Controller,
  Get,
  Headers,
  HttpCode,
  Inject,
  Logger,
  NotFoundException,
  Post,
  Req,
  Res,
  UseInterceptors,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { type Actor, CurrentActor, Public, RequireRoles } from '@trame/platform/auth';
import { CLOCK, type Clock } from '@trame/platform/clock';
import {
  ErrorMappingInterceptor,
  invalidRequest,
  ProblemDetailsException,
} from '@trame/platform/problem-details';
import { type DemoSessionV1 } from '@trame/shared/contracts';
import type { Request, Response } from 'express';
import { z } from 'zod';
import type { Env } from '../../../config/env.schema';
import { comesFrom } from './demo-access-policy';
import { DEMO_VISITOR_ROLE } from './demo-actor-resolver';
import { readSessionCookie, writeSessionCookie } from './demo-session-cookie';
import type { DemoSession, DemoSessions } from './demo-sessions';
import { EnterDemo, EntryRetryExpiredError } from './enter-demo';
import { DemoSessionEndedError, ResetDemo } from './reset-demo';

export const DEMO_SESSIONS = Symbol('DEMO_SESSIONS');

/** Entrée en démonstration sans compte, et session du visiteur (US-021, ADR-0039). */
@Controller('demo/session')
@UseInterceptors(
  new ErrorMappingInterceptor([
    { error: EntryRetryExpiredError, status: 409 },
    { error: DemoSessionEndedError, status: 404 },
  ]),
)
export class DemoSessionController {
  private readonly logger = new Logger(DemoSessionController.name);

  constructor(
    private readonly enterDemo: EnterDemo,
    private readonly resetDemo: ResetDemo,
    @Inject(DEMO_SESSIONS) private readonly sessions: DemoSessions,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly config: ConfigService<Env, true>,
  ) {}

  /** Ouvre la démonstration, ou retrouve celle du navigateur ou de la même tentative. */
  @Post()
  @Public()
  @HttpCode(200)
  async enter(
    @Headers('idempotency-key') key: unknown,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<DemoSessionV1> {
    this.checkEntryIsOpenTo(request);
    const { session, newToken } = await this.enterDemo.execute({
      entryKey: demoKeyOf(key),
      currentToken: readSessionCookie(request),
    });
    if (newToken !== undefined) {
      writeSessionCookie(response, newToken, session, this.clock);
      this.logger.log({ event: 'demo_entered', demoSessionId: session.id });
    }
    return toDemoSessionV1(session);
  }

  /** La session du navigateur, après un rechargement de la page. */
  @Get()
  @RequireRoles(DEMO_VISITOR_ROLE)
  async current(@CurrentActor() actor: Actor): Promise<DemoSessionV1> {
    const session = await this.sessions.findByOrganization(actor.organizationId);
    if (session === undefined) {
      throw new NotFoundException();
    }
    return toDemoSessionV1(session);
  }

  /** Remplace l'entrepôt du visiteur par une copie neuve. Sa session et ses quotas continuent. */
  @Post('reset')
  @RequireRoles(DEMO_VISITOR_ROLE)
  @HttpCode(200)
  async reset(
    @CurrentActor() actor: Actor,
    @Headers('idempotency-key') key: unknown,
  ): Promise<DemoSessionV1> {
    const session = await this.resetDemo.execute({
      sessionId: actor.userId,
      resetKey: demoKeyOf(key),
    });
    this.logger.log({ event: 'demo_reset', demoSessionId: session.id });
    return toDemoSessionV1(session);
  }

  /** Sans origine configurée, la démonstration est fermée : la route répond comme une inconnue. */
  private checkEntryIsOpenTo(request: Request): void {
    const allowedOrigin = this.config.get('DEMO_ORIGIN', { infer: true });
    if (allowedOrigin === undefined) {
      throw new NotFoundException();
    }
    if (!comesFrom(allowedOrigin, request)) {
      throw new ProblemDetailsException({
        status: 403,
        detail: 'Cette demande ne vient pas du site de la démonstration.',
      });
    }
  }
}

/**
 * Un UUID v4 obligatoire, plutôt qu'une clé libre : deux visiteurs qui enverraient la même clé
 * simple partageraient une session.
 */
function demoKeyOf(key: unknown): string {
  const parsed = z.uuidv4().safeParse(key);
  if (!parsed.success) {
    throw invalidRequest([
      {
        pointer: '#/Idempotency-Key',
        detail: 'Idempotency-Key doit être un UUID version 4.',
        code: 'invalid_idempotency_key',
      },
    ]);
  }
  return parsed.data.toLowerCase();
}

function toDemoSessionV1(session: DemoSession): DemoSessionV1 {
  return {
    siteId: session.siteId,
    weekStartsOn: session.weekStartsOn.toString(),
    expiresAt: session.expiresAt.toString(),
  };
}
