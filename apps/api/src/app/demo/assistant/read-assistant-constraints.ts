import type { GetSite } from '@trame/api/organization/application';
import type { GetSiteRuleParameters } from '@trame/api/rules/application';
import { schedulingRulesFor } from '@trame/api/scheduling/domain';
import type { ListWeekAbsences } from '@trame/api/staff/application';
import type {
  AssistantConstraintsV1,
  ReadAssistantConstraintsRequestV1,
} from '@trame/shared/contracts';
import { toRuleLimits } from '../../scheduling/rule-limits';
import type { DemoSession } from '../access/demo-sessions';
import { designationOf, type ReadAssistantCatalog } from './assistant-catalog';
import { resolveFilters } from './assistant-filters';
import { atSite } from './planning-description';
import { describeRule } from './rule-description';

/** Les règles et les absences de la semaine, telles que le prochain calcul les appliquera. */
export class ReadAssistantConstraints {
  constructor(
    private readonly getSite: GetSite,
    private readonly getSiteRuleParameters: GetSiteRuleParameters,
    private readonly listWeekAbsences: ListWeekAbsences,
    private readonly readCatalog: ReadAssistantCatalog,
  ) {}

  async execute(
    session: DemoSession,
    request: ReadAssistantConstraintsRequestV1,
  ): Promise<AssistantConstraintsV1> {
    const { organizationId, siteId, weekStartsOn } = session;
    const catalog = await this.readCatalog.execute(session);
    const { employeeId } = resolveFilters(request, session, catalog);
    const { timeZone } = await this.getSite.execute({ organizationId, siteId });
    const parameters = await this.getSiteRuleParameters.execute({ organizationId, siteId });
    const weekAbsences = await this.listWeekAbsences.execute({
      organizationId,
      siteId,
      weekStartsOn,
    });
    const askedAbsences = weekAbsences.filter(
      (absence) => employeeId === undefined || absence.employeeId === employeeId,
    );
    return {
      rules: schedulingRulesFor(toRuleLimits(parameters)).map(describeRule),
      // Champ par champ : le motif d'une absence ne doit jamais partir.
      absences: askedAbsences.map((absence) => ({
        employee: designationOf(absence.employeeId, catalog.employeeReferences),
        startsAt: atSite(absence.startsAt, timeZone.id),
        endsAt: atSite(absence.endsAt, timeZone.id),
      })),
    };
  }
}
