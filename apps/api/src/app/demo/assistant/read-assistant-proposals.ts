import type { GetScheduleGeneration, ReviewProposals } from '@trame/api/scheduling/application';
import type { AdjustmentProposal, AdjustmentProposalStatus } from '@trame/api/scheduling/domain';
import type {
  AssistantPlanningV1,
  ScheduleAssignmentV1,
  SchedulingProblemV1,
} from '@trame/shared/contracts';
import type { DemoSession } from '../access/demo-sessions';
import { type AssistantCatalog, designationOf } from './assistant-catalog';
import { atSite, describeShift } from './planning-description';

type Proposal = AssistantPlanningV1['proposals'][number];

const MESSAGES: Record<AdjustmentProposalStatus, string> = {
  PENDING: 'Le visiteur n’a pas encore choisi.',
  APPLIED: 'Le visiteur l’a appliquée. Il a pu l’annuler depuis : le planning lu fait foi.',
  REFUSED: 'Le visiteur l’a refusée.',
  OUTDATED: 'Le planning a changé avant son choix : elle ne peut plus être appliquée.',
};

/** La suite que le visiteur a donnée aux dernières propositions de l'assistant. */
export class ReadAssistantProposals {
  constructor(
    private readonly reviewProposals: ReviewProposals,
    private readonly getGeneration: GetScheduleGeneration,
  ) {}

  async execute(session: DemoSession, catalog: AssistantCatalog): Promise<Proposal[]> {
    const problems = new Map<string, SchedulingProblemV1>();
    const described: Proposal[] = [];
    for (const proposal of await this.reviewProposals.recent(session)) {
      const problem = problems.get(proposal.generationId) ?? (await this.problemOf(proposal));
      problems.set(proposal.generationId, problem);
      described.push(describe(proposal, problem, catalog));
    }
    return described;
  }

  /** Les créneaux d'une proposition sont ceux du calcul sur lequel elle a été faite. */
  private async problemOf(proposal: AdjustmentProposal): Promise<SchedulingProblemV1> {
    return (await this.getGeneration.execute(proposal)).problem;
  }
}

function describe(
  { status, createdAt, adjustment }: AdjustmentProposal,
  problem: SchedulingProblemV1,
  catalog: AssistantCatalog,
): Proposal {
  const describeAssignment = ({ shiftId, employeeId }: ScheduleAssignmentV1) => {
    const shift = problem.shifts.find(({ id }) => id === shiftId);
    if (shift === undefined) {
      throw new Error('Une proposition cite un créneau absent de son calcul.');
    }
    const { date, shiftTemplate, position } = describeShift(shift, catalog);
    const employee = designationOf(employeeId, catalog.employeeReferences);
    return { employee, date, shiftTemplate, position };
  };
  return {
    state: status,
    message: MESSAGES[status],
    proposedAt: atSite(createdAt, problem.timeZone),
    removed: adjustment.removed.map(describeAssignment),
    added: adjustment.added.map(describeAssignment),
  };
}
