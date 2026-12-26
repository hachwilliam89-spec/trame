import type { CheckAdjustments, ProposeAdjustment } from '@trame/api/scheduling/application';
import type {
  AssistantChangeCheckV1,
  AssistantChangeProposalV1,
  CheckAssistantChangeRequestV1,
} from '@trame/shared/contracts';
import type { DemoSession } from '../access/demo-sessions';
import type { ReadChangeContext } from './change-context';
import { describeVerdict } from './change-verdict';

/** Changements imaginés par l'assistant : le moteur les juge, et le visiteur seul les applique. */
export class AssistantChanges {
  constructor(
    private readonly readContext: ReadChangeContext,
    private readonly checkAdjustments: CheckAdjustments,
    private readonly proposeAdjustment: ProposeAdjustment,
  ) {}

  /** Rend le verdict du moteur, sans rien enregistrer. */
  async check(
    session: DemoSession,
    request: CheckAssistantChangeRequestV1,
  ): Promise<AssistantChangeCheckV1> {
    const context = await this.readContext.execute(session, request);
    const { checks } = await this.checkAdjustments.execute({
      organizationId: session.organizationId,
      generationId: context.planning.generation.id,
      adjustments: [context.adjustment],
    });
    const [check] = checks;
    if (check === undefined) {
      throw new Error('Le moteur n’a pas rendu de verdict pour ce changement.');
    }
    return describeVerdict(check, context);
  }

  /** Montre le changement au visiteur, si aucune règle ne le refuse. */
  async propose(
    session: DemoSession,
    request: CheckAssistantChangeRequestV1,
  ): Promise<AssistantChangeProposalV1> {
    const context = await this.readContext.execute(session, request);
    const { organizationId, siteId, weekStartsOn } = session;
    const { check, proposal } = await this.proposeAdjustment.execute({
      organizationId,
      siteId,
      weekStartsOn,
      generationId: context.planning.generation.id,
      adjustment: context.adjustment,
    });
    return { ...describeVerdict(check, context), isProposed: proposal !== undefined };
  }
}
