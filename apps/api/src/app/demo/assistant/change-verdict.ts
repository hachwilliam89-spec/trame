import type { CurrentPlanningVersion } from '@trame/api/scheduling/application';
import type {
  AdjustmentCheckV1,
  AssistantChangeCheckV1,
  ScheduleAdjustmentV1,
} from '@trame/shared/contracts';
import { type AssistantCatalog, designationOf } from './assistant-catalog';
import type { ChangeContext } from './change-context';
import { describeFinding } from './change-finding';
import { describeOrigin, describeShift } from './planning-description';

type TouchedShift = Pick<
  AssistantChangeCheckV1['coverage'][number],
  'date' | 'shiftTemplate' | 'position'
>;

/** Le verdict du moteur sur un changement, sans nom ni identifiant interne. */
export function describeVerdict(
  check: AdjustmentCheckV1,
  { planning, latestAttempt, catalog, adjustment }: ChangeContext,
): AssistantChangeCheckV1 {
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
