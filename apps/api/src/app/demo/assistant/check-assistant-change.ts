import {
  CheckAdjustments,
  type CurrentPlanningVersion,
  type GetCurrentPlanning,
  InapplicableAdjustmentError,
} from '@trame/api/scheduling/application';
import type {
  AdjustmentCheckV1,
  AssistantChangeCheckV1,
  CheckAssistantChangeRequestV1,
  ScheduleAdjustmentV1,
} from '@trame/shared/contracts';
import type { DemoSession } from '../access/demo-sessions';
import {
  type AssistantCatalog,
  designationOf,
  type ReadAssistantCatalog,
} from './assistant-catalog';
import { InvalidAssistantRequestError } from './assistant-filters';
import { describeFinding } from './change-finding';
import { describeOrigin, describeShift } from './planning-description';
import { RequestedChangeReader } from './requested-change';

type TouchedShift = Pick<
  AssistantChangeCheckV1['coverage'][number],
  'date' | 'shiftTemplate' | 'position'
>;

/** Fait juger par le moteur un changement imaginé par l'assistant, sans rien enregistrer. */
export class CheckAssistantChange {
  constructor(
    private readonly getCurrentPlanning: GetCurrentPlanning,
    private readonly readCatalog: ReadAssistantCatalog,
    private readonly checkAdjustments: CheckAdjustments,
  ) {}

  /** @throws InvalidAssistantRequestError, AdjustmentCheckUnavailableError */
  async execute(
    session: DemoSession,
    request: CheckAssistantChangeRequestV1,
  ): Promise<AssistantChangeCheckV1> {
    const catalog = await this.readCatalog.execute(session);
    const { planning, latestAttempt } = await this.getCurrentPlanning.execute(session);
    if (planning === undefined) {
      throw new InvalidAssistantRequestError(
        'Aucun planning n’est affiché : il n’y a rien à changer. read_planning dit où en est le calcul.',
      );
    }
    const adjustment = new RequestedChangeReader(session, planning, catalog).read(request);
    const check = await this.judge(session.organizationId, planning, adjustment);
    return {
      ...describeOrigin(planning, latestAttempt),
      isAllowed: check.accepted,
      findings: check.violations.map((violation) => ({
        ...describeFinding(violation, catalog),
        shifts: violation.shiftIds.map((shiftId) => touchedShift(shiftId, planning, catalog)),
      })),
      plannedHours: plannedHoursOf(planning, adjustment, catalog),
      coverage: check.coverage.map(({ shiftId, requiredCount, assignedCount }) => ({
        ...touchedShift(shiftId, planning, catalog),
        requiredPlaces: requiredCount,
        filledPlaces: assignedCount,
        missingPlaces: requiredCount - assignedCount,
      })),
    };
  }

  private async judge(
    organizationId: string,
    { generation }: CurrentPlanningVersion,
    adjustment: ScheduleAdjustmentV1,
  ): Promise<AdjustmentCheckV1> {
    const query = { organizationId, generationId: generation.id, adjustments: [adjustment] };
    try {
      const [check] = (await this.checkAdjustments.execute(query)).checks;
      if (check === undefined) {
        throw new Error('Le moteur n’a pas rendu de verdict pour ce changement.');
      }
      return check;
    } catch (error) {
      if (error instanceof InapplicableAdjustmentError) {
        throw new InvalidAssistantRequestError(
          'Ce changement ne correspond pas au planning affiché : une affectation à retirer n’y est pas, une affectation à ajouter y est déjà, ou le créneau est complet. Relisez read_planning et read_coverage.',
        );
      }
      throw error;
    }
  }
}

function touchedShift(
  shiftId: string,
  { generation }: CurrentPlanningVersion,
  catalog: AssistantCatalog,
): TouchedShift {
  const shift = generation.problem.shifts.find(({ id }) => id === shiftId);
  if (shift === undefined) {
    throw new Error('Le moteur a cité un créneau absent du planning.');
  }
  const { date, shiftTemplate, position } = describeShift(shift, catalog);
  return { date, shiftTemplate, position };
}

function plannedHoursOf(
  { generation, adjusted }: CurrentPlanningVersion,
  { removed, added }: ScheduleAdjustmentV1,
  { employeeReferences }: AssistantCatalog,
): AssistantChangeCheckV1['plannedHours'] {
  const minutesOfShift = new Map(
    generation.problem.shifts.map((shift) => [shift.id, shift.effectiveMinutes]),
  );
  const minutesOf = (employeeId: string, assignments: ScheduleAdjustmentV1['removed']): number => {
    let total = 0;
    for (const assignment of assignments) {
      if (assignment.employeeId === employeeId) {
        total += minutesOfShift.get(assignment.shiftId) ?? 0;
      }
    }
    return total;
  };
  const concerned = new Set([...removed, ...added].map(({ employeeId }) => employeeId));
  return Array.from(concerned, (employeeId) => {
    const before = minutesOf(employeeId, adjusted.schedule.assignments);
    return {
      employee: designationOf(employeeId, employeeReferences),
      weeklyEffectiveMinutesBefore: before,
      weeklyEffectiveMinutesAfter:
        before - minutesOf(employeeId, removed) + minutesOf(employeeId, added),
    };
  });
}
