import {
  composeSchedulingProblem,
  DEMO_SOLVE_PARAMETERS,
  ensureWeekStartsOnMonday,
  isSameWeek,
  type ScheduleGeneration,
  stableObjectiveFrom,
} from '@trame/api/scheduling/domain';
import type { Clock } from '@trame/platform/clock';
import type { IdGenerator } from '@trame/platform/ids';
import type { IdempotencyKey } from '@trame/platform/idempotency';
import { prepareOutboxMessage } from '@trame/platform/outbox';
import {
  SCHEDULE_MESSAGE_MAX_BYTES,
  type ScheduleRequestedV1,
  scheduleRequestedV1,
  type SchedulingProblemV1,
} from '@trame/shared/contracts';
import {
  IdempotencyKeyReusedError,
  ReferenceGenerationNotFoundError,
  ScheduleRequestOutOfBoundsError,
  ScheduleRequestTooLargeError,
  SiteNotFoundError,
} from './generation.errors';
import type { ScheduleGenerations } from './schedule-generations';
import type { WeekPlanningSource } from './week-planning-source';

export interface StartScheduleGenerationCommand {
  organizationId: string;
  siteId: string;
  /** Lundi de la semaine. */
  weekStartsOn: Temporal.PlainDate;
  key: IdempotencyKey;
  /** Génération affichée dont le calcul garde le plus d'affectations (US-065). */
  referenceGenerationId?: string;
}

/** Fige le problème de la semaine et le confie au moteur par l'outbox, sans calculer ici. */
export class StartScheduleGeneration {
  constructor(
    private readonly generations: ScheduleGenerations,
    private readonly planning: WeekPlanningSource,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
  ) {}

  async execute(command: StartScheduleGenerationCommand): Promise<ScheduleGeneration> {
    ensureWeekStartsOnMonday(command.weekStartsOn);
    // Une demande rejouée rend la génération d'origine, même si les besoins ont changé depuis.
    const previous = await this.generations.findByKey(command.organizationId, command.key);
    if (previous !== undefined) {
      return sameRequestOrThrow(previous, command);
    }
    const generation = await this.prepare(command);
    const message = prepareOutboxMessage<ScheduleRequestedV1['payload']>(
      {
        organizationId: generation.organizationId,
        type: 'scheduling.schedule-requested.v1',
        payload: {
          generationId: generation.id,
          problem: generation.problem,
          parameters: generation.parameters,
        },
      },
      this.clock,
      this.ids,
    );
    ensureSendable(message);
    const registered = await this.generations.register({ generation, key: command.key, message });
    // Deux demandes simultanées sur la même clé : la gagnante doit porter la même semaine.
    return sameRequestOrThrow(registered, command);
  }

  private async prepare(command: StartScheduleGenerationCommand): Promise<ScheduleGeneration> {
    const planning = await this.planning.read(
      command.organizationId,
      command.siteId,
      command.weekStartsOn,
    );
    if (planning === undefined) {
      throw new SiteNotFoundError();
    }
    const objective = await this.objectiveOf(command);
    const { problem, excludedEmployees, absenceValuations, warnings } = composeSchedulingProblem(
      planning,
      objective,
    );
    return {
      id: this.ids.next(),
      organizationId: command.organizationId,
      siteId: command.siteId,
      weekStartsOn: command.weekStartsOn,
      status: 'QUEUED',
      problem,
      parameters: DEMO_SOLVE_PARAMETERS,
      excludedEmployees,
      absenceValuations,
      warnings,
      referenceGenerationId: command.referenceGenerationId,
      createdAt: this.clock.now(),
    };
  }

  /** Mode standard sans référence ; sinon, le mode stable de la génération désignée (US-065). */
  private async objectiveOf(
    command: StartScheduleGenerationCommand,
  ): Promise<SchedulingProblemV1['objective'] | undefined> {
    if (command.referenceGenerationId === undefined) {
      return undefined;
    }
    const reference = await this.generations.findById(
      command.organizationId,
      command.referenceGenerationId,
    );
    if (reference === undefined) {
      throw new ReferenceGenerationNotFoundError();
    }
    return stableObjectiveFrom(reference, command.siteId, command.weekStartsOn);
  }
}

/**
 * Vérifié avant d'écrire, par le contrat et la taille que le relais et le moteur appliquent : une
 * demande refusée ensuite resterait en tête de l'outbox de génération et la bloquerait.
 */
function ensureSendable(message: unknown): void {
  if (!scheduleRequestedV1.safeParse(message).success) {
    throw new ScheduleRequestOutOfBoundsError();
  }
  if (publishedBytes(message) > SCHEDULE_MESSAGE_MAX_BYTES) {
    throw new ScheduleRequestTooLargeError();
  }
}

/** Le relais publie le message tel qu'il est enregistré, sérialisé en JSON. */
function publishedBytes(message: unknown): number {
  return new TextEncoder().encode(JSON.stringify(message)).length;
}

function sameRequestOrThrow(
  generation: ScheduleGeneration,
  command: StartScheduleGenerationCommand,
): ScheduleGeneration {
  const sameReference = generation.referenceGenerationId === command.referenceGenerationId;
  if (!isSameWeek(generation, command.siteId, command.weekStartsOn) || !sameReference) {
    throw new IdempotencyKeyReusedError();
  }
  return generation;
}
