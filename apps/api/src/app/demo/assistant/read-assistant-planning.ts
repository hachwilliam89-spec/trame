import type { CurrentPlanningVersion, GetCurrentPlanning } from '@trame/api/scheduling/application';
import type { AssistantPlanningV1, ReadAssistantPlanningRequestV1 } from '@trame/shared/contracts';
import type { DemoSession } from '../access/demo-sessions';
import {
  type AssistantCatalog,
  designationOf,
  type ReadAssistantCatalog,
} from './assistant-catalog';
import { type ResolvedFilters, resolveFilters } from './assistant-filters';
import {
  describeLatestCalculation,
  describeOrigin,
  describeShift,
  shiftsMatching,
} from './planning-description';
import type { ReadAssistantProposals } from './read-assistant-proposals';

type Planning = NonNullable<AssistantPlanningV1['planning']>;

/** Le planning que voit le visiteur, chaque salarié sous son repère. */
export class ReadAssistantPlanning {
  constructor(
    private readonly getCurrentPlanning: GetCurrentPlanning,
    private readonly readCatalog: ReadAssistantCatalog,
    private readonly readProposals: ReadAssistantProposals,
  ) {}

  async execute(
    session: DemoSession,
    request: ReadAssistantPlanningRequestV1,
  ): Promise<AssistantPlanningV1> {
    const catalog = await this.readCatalog.execute(session);
    const filters = resolveFilters(request, session, catalog);
    const current = await this.getCurrentPlanning.execute(session);
    const { planning, latestAttempt } = current;
    return {
      latestCalculation: describeLatestCalculation(current),
      planning:
        planning === undefined
          ? null
          : {
              ...describeOrigin(planning, latestAttempt),
              assignments: assignmentsOf(planning, filters, catalog),
              plannedHours: plannedHoursOf(planning, filters.employeeId, catalog),
            },
      proposals: await this.readProposals.execute(session, catalog),
    };
  }
}

function assignmentsOf(
  planning: CurrentPlanningVersion,
  filters: ResolvedFilters,
  catalog: AssistantCatalog,
): Planning['assignments'] {
  const assignments: Planning['assignments'] = [];
  for (const shift of shiftsMatching(planning, filters)) {
    for (const { shiftId, employeeId } of planning.adjusted.schedule.assignments) {
      if (shiftId === shift.id && isAsked(employeeId, filters.employeeId)) {
        assignments.push({
          ...describeShift(shift, catalog),
          effectiveMinutes: shift.effectiveMinutes,
          employee: designationOf(employeeId, catalog.employeeReferences),
        });
      }
    }
  }
  return assignments;
}

/** Tous les salariés du site, même sans aucun créneau : zéro heure est une réponse utile. */
function plannedHoursOf(
  { generation, adjusted }: CurrentPlanningVersion,
  askedEmployeeId: string | undefined,
  { employeeReferences }: AssistantCatalog,
): Planning['plannedHours'] {
  const minutesOfShift = new Map(
    generation.problem.shifts.map((shift) => [shift.id, shift.effectiveMinutes]),
  );
  const plannedHours: Planning['plannedHours'] = [];
  for (const [employeeId, employee] of employeeReferences) {
    if (!isAsked(employeeId, askedEmployeeId)) {
      continue;
    }
    let weeklyEffectiveMinutes = 0;
    for (const assignment of adjusted.schedule.assignments) {
      if (assignment.employeeId === employeeId) {
        weeklyEffectiveMinutes += minutesOfShift.get(assignment.shiftId) ?? 0;
      }
    }
    plannedHours.push({ employee, weeklyEffectiveMinutes });
  }
  return plannedHours;
}

function isAsked(employeeId: string, askedEmployeeId: string | undefined): boolean {
  return askedEmployeeId === undefined || employeeId === askedEmployeeId;
}
