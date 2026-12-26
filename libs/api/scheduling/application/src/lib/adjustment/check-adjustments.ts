import { draftSchedule } from '@trame/api/scheduling/domain';
import type { AdjustmentChecksV1, ScheduleAdjustmentV1 } from '@trame/shared/contracts';
import { readDraft } from '../draft/adjusted-schedule';
import type { ScheduleDrafts } from '../draft/schedule-drafts';
import type { ScheduleGenerations } from '../generation/schedule-generations';
import type { AdjustmentChecker } from './adjustment-checker';

export interface CheckAdjustmentsQuery {
  organizationId: string;
  /** Génération du planning affiché. */
  generationId: string;
  adjustments: ScheduleAdjustmentV1[];
}

/**
 * Fait juger des ajustements par la PE, sans rien enregistrer (US-070). Le moteur reçoit
 * l'instantané du calcul : un besoin ou une absence modifiés depuis ne changent pas le verdict. Les
 * ajustements déjà enregistrés sont pris en compte (US-073).
 */
export class CheckAdjustments {
  constructor(
    private readonly generations: ScheduleGenerations,
    private readonly drafts: ScheduleDrafts,
    private readonly checker: AdjustmentChecker,
  ) {}

  async execute(query: CheckAdjustmentsQuery): Promise<AdjustmentChecksV1> {
    const { generation, draft } = await readDraft(this.generations, this.drafts, query);
    return this.checker.check({
      problem: generation.problem,
      assignments: draftSchedule(generation, draft).assignments,
      adjustments: query.adjustments,
    });
  }
}
