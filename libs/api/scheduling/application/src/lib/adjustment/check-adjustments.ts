import { scheduleOf } from '@trame/api/scheduling/domain';
import type { AdjustmentChecksV1, ScheduleAdjustmentV1 } from '@trame/shared/contracts';
import { ScheduleGenerationNotFoundError } from '../generation/generation.errors';
import type { ScheduleGenerations } from '../generation/schedule-generations';
import type { AdjustmentChecker } from './adjustment-checker';
import { NoScheduleToAdjustError } from './adjustment.errors';

export interface CheckAdjustmentsQuery {
  organizationId: string;
  /** Génération du planning affiché. */
  generationId: string;
  adjustments: ScheduleAdjustmentV1[];
}

/**
 * Fait juger des ajustements par la PE, sans rien enregistrer (US-070). Le moteur reçoit
 * l'instantané du calcul : un besoin ou une absence modifiés depuis ne changent pas le verdict.
 */
export class CheckAdjustments {
  constructor(
    private readonly generations: ScheduleGenerations,
    private readonly checker: AdjustmentChecker,
  ) {}

  async execute(query: CheckAdjustmentsQuery): Promise<AdjustmentChecksV1> {
    const generation = await this.generations.findById(query.organizationId, query.generationId);
    if (generation === undefined) {
      throw new ScheduleGenerationNotFoundError();
    }
    const schedule = scheduleOf(generation);
    if (schedule === undefined) {
      throw new NoScheduleToAdjustError();
    }
    return this.checker.check({
      problem: generation.problem,
      assignments: schedule.assignments,
      adjustments: query.adjustments,
    });
  }
}
