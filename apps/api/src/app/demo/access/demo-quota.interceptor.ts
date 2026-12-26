import {
  type CallHandler,
  type ExecutionContext,
  Injectable,
  type NestInterceptor,
} from '@nestjs/common';
import type { Actor, AuthenticatedRequest } from '@trame/platform/auth';
import { IdempotencyKey, InvalidIdempotencyKeyError } from '@trame/platform/idempotency';
import { ProblemDetailsException } from '@trame/platform/problem-details';
import { problemTypes } from '@trame/shared/contracts';
import { type Observable, defer, lastValueFrom, throwError } from 'rxjs';
import { catchError, mergeMap } from 'rxjs/operators';
import { AdmitDemoRequest } from './admit-demo-request';
import { isRead, routeOf } from './demo-access-policy';
import { DEMO_VISITOR_ROLE } from './demo-actor-resolver';
import { type DemoLimitKind, DemoLimitReachedError } from './demo-limits';

const GENERATION_ROUTE = 'POST /api/v1/schedule-generations';
/** Appliquent elles-mêmes leur quota, dans la transaction qui remplace le scénario. */
const REPLACEMENT_ROUTES: ReadonlySet<string> = new Set([
  'POST /api/v1/demo/session/reset',
  'POST /api/v1/demo/scenario-import',
]);

const PROBLEMS: Record<DemoLimitKind, { status: number; type: string }> = {
  QUOTA: { status: 429, type: problemTypes.demoQuotaExceeded },
  GENERATION_IN_PROGRESS: { status: 429, type: problemTypes.demoGenerationInProgress },
  CAPACITY: { status: 503, type: problemTypes.demoCapacityReached },
};

/** Quotas d'un visiteur de la démonstration. Les comptes ne sont pas concernés. */
@Injectable()
export class DemoQuotaInterceptor implements NestInterceptor {
  constructor(private readonly admission: AdmitDemoRequest) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    return this.admitted(request, next).pipe(
      catchError((error: unknown) => throwError(() => toProblem(error))),
    );
  }

  private admitted(request: AuthenticatedRequest, next: CallHandler): Observable<unknown> {
    const { actor } = request;
    const isVisitor = actor?.roles.includes(DEMO_VISITOR_ROLE) ?? false;
    if (actor === undefined || !isVisitor || isRead(request)) {
      return next.handle();
    }
    if (REPLACEMENT_ROUTES.has(routeOf(request))) {
      return next.handle();
    }
    if (routeOf(request) === GENERATION_ROUTE) {
      return defer(() => this.generate(actor, request, next));
    }
    return defer(() => this.admission.admitWrite(actor.userId)).pipe(mergeMap(() => next.handle()));
  }

  private async generate(
    actor: Actor,
    request: AuthenticatedRequest,
    next: CallHandler,
  ): Promise<unknown> {
    const key = readKey(request);
    if (key === undefined) {
      // Le contrôleur refuse la requête avec son propre message ; aucun calcul ne part.
      return lastValueFrom(next.handle());
    }
    const reservationId = await this.admission.admitGeneration({
      sessionId: actor.userId,
      organizationId: actor.organizationId,
      key,
    });
    if (reservationId === undefined) {
      return lastValueFrom(next.handle());
    }
    try {
      const result = await lastValueFrom(next.handle());
      await this.admission.confirmGeneration(reservationId);
      return result;
    } catch (error) {
      await this.admission.cancelGeneration(reservationId);
      throw error;
    }
  }
}

function readKey(request: AuthenticatedRequest): IdempotencyKey | undefined {
  try {
    return IdempotencyKey.of(request.headers['idempotency-key']);
  } catch (error) {
    if (error instanceof InvalidIdempotencyKeyError) {
      return undefined;
    }
    throw error;
  }
}

function toProblem(error: unknown): unknown {
  if (!(error instanceof DemoLimitReachedError)) {
    return error;
  }
  return new ProblemDetailsException(
    { ...PROBLEMS[error.kind], detail: error.message },
    { headers: { 'Retry-After': String(error.retryAfterSeconds) } },
  );
}
