import {
  CountPendingGenerations,
  type PendingGenerations,
  type ScheduleGenerations,
} from '@trame/api/scheduling/application';
import type { Clock } from '@trame/platform/clock';
import type { IdempotencyKey } from '@trame/platform/idempotency';
import {
  type DemoLimits,
  ensureNoGenerationInProgress,
  ensureRoomForGeneration,
  ensureWithinQuota,
  quotaWindowStart,
} from './demo-limits';
import {
  type DemoCapacity,
  type DemoUsageKind,
  type DemoUsages,
  unsettledSince,
} from './demo-usages';

export interface AdmissionSteps {
  usages: DemoUsages;
  capacity: DemoCapacity;
  generations: ScheduleGenerations;
  pendingGenerations: PendingGenerations;
}

/** Une admission s'exécute tout ou rien : vérifier et consommer un quota ne se séparent pas. */
export interface AdmissionUnitOfWork {
  run<Result>(work: (steps: AdmissionSteps) => Promise<Result>): Promise<Result>;
}

export interface GenerationAdmissionRequest {
  sessionId: string;
  organizationId: string;
  key: IdempotencyKey;
}

/** Applique les quotas d'un visiteur avant que sa demande n'atteigne le contexte métier. */
export class AdmitDemoRequest {
  constructor(
    private readonly unitOfWork: AdmissionUnitOfWork,
    private readonly clock: Clock,
    private readonly limits: DemoLimits,
  ) {}

  /** @throws DemoLimitReachedError */
  admitWrite(sessionId: string): Promise<void> {
    return this.consume(sessionId, 'WRITE', this.limits.writesPerHour);
  }

  /**
   * Compté à part : un assistant trop curieux ne bloque pas l'écran du visiteur.
   *
   * @throws DemoLimitReachedError
   */
  admitAssistantRead(sessionId: string): Promise<void> {
    return this.consume(sessionId, 'ASSISTANT_READ', this.limits.assistantReadsPerHour);
  }

  /** @throws DemoLimitReachedError */
  admitAssistantProposal(sessionId: string): Promise<void> {
    return this.consume(sessionId, 'PROPOSAL', this.limits.assistantProposalsPerHour);
  }

  /**
   * Réserve un calcul, à confirmer ou à annuler ensuite. Une demande répétée retrouve sa
   * génération : elle ne réserve rien.
   *
   * @returns l'identifiant de la réservation, absent pour une demande répétée.
   * @throws DemoLimitReachedError
   */
  admitGeneration(request: GenerationAdmissionRequest): Promise<string | undefined> {
    const { sessionId, organizationId, key } = request;
    return this.unitOfWork.run(async (steps) => {
      const now = this.clock.now();
      const load = await steps.capacity.lockAndRead(now);
      const repeated = await steps.generations.findByKey(organizationId, key);
      if (repeated !== undefined) {
        return undefined;
      }
      ensureNoGenerationInProgress(await this.isGenerating(steps, request, now));
      const recent = await steps.usages.listSince(sessionId, 'GENERATION', quotaWindowStart(now));
      ensureWithinQuota(recent, this.limits.generationsPerHour, now);
      ensureRoomForGeneration(load, this.limits);
      return steps.usages.record(sessionId, 'GENERATION', now);
    });
  }

  confirmGeneration(reservationId: string): Promise<void> {
    return this.unitOfWork.run(({ usages }) => usages.settle(reservationId, this.clock.now()));
  }

  cancelGeneration(reservationId: string): Promise<void> {
    return this.unitOfWork.run(({ usages }) => usages.cancel(reservationId));
  }

  private consume(sessionId: string, kind: DemoUsageKind, hourlyLimit: number): Promise<void> {
    return this.unitOfWork.run(async ({ usages }) => {
      await usages.lockSession(sessionId);
      const now = this.clock.now();
      const recent = await usages.listSince(sessionId, kind, quotaWindowStart(now));
      ensureWithinQuota(recent, hourlyLimit, now);
      await usages.record(sessionId, kind, now);
    });
  }

  /** Vrai aussi pour une demande admise dont la génération n'est pas encore enregistrée. */
  private async isGenerating(
    steps: AdmissionSteps,
    { sessionId, organizationId }: GenerationAdmissionRequest,
    now: Temporal.Instant,
  ): Promise<boolean> {
    if (await steps.usages.hasUnsettledGeneration(sessionId, unsettledSince(now))) {
      return true;
    }
    const pending = new CountPendingGenerations(steps.pendingGenerations);
    return (await pending.execute([organizationId])) > 0;
  }
}
