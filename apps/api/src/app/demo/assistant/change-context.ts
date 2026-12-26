import type {
  CurrentPlanning,
  CurrentPlanningVersion,
  GetCurrentPlanning,
} from '@trame/api/scheduling/application';
import type { CheckAssistantChangeRequestV1, ScheduleAdjustmentV1 } from '@trame/shared/contracts';
import type { DemoSession } from '../access/demo-sessions';
import type { AssistantCatalog, ReadAssistantCatalog } from './assistant-catalog';
import { InvalidAssistantRequestError } from './assistant-filters';
import { RequestedChangeReader } from './requested-change';

/** Un changement demandé par l'assistant, traduit pour le moteur, et le planning qu'il touche. */
export interface ChangeContext {
  readonly planning: CurrentPlanningVersion;
  readonly latestAttempt: CurrentPlanning['latestAttempt'];
  readonly catalog: AssistantCatalog;
  readonly adjustment: ScheduleAdjustmentV1;
}

export class ReadChangeContext {
  constructor(
    private readonly getCurrentPlanning: GetCurrentPlanning,
    private readonly readCatalog: ReadAssistantCatalog,
  ) {}

  /** @throws InvalidAssistantRequestError */
  async execute(
    session: DemoSession,
    request: CheckAssistantChangeRequestV1,
  ): Promise<ChangeContext> {
    const catalog = await this.readCatalog.execute(session);
    const { planning, latestAttempt } = await this.getCurrentPlanning.execute(session);
    if (planning === undefined) {
      throw new InvalidAssistantRequestError(
        'Aucun planning n’est affiché : il n’y a rien à changer. read_planning dit où en est le calcul.',
      );
    }
    const adjustment = new RequestedChangeReader(session, planning, catalog).read(request);
    return { planning, latestAttempt, catalog, adjustment };
  }
}
