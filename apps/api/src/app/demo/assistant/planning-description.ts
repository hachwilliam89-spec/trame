import type { CurrentPlanning, CurrentPlanningVersion } from '@trame/api/scheduling/application';
import { type ScheduleGeneration, scheduleOf } from '@trame/api/scheduling/domain';
import type { AssistantPlanningV1, SchedulingProblemV1 } from '@trame/shared/contracts';
import { type AssistantCatalog, designationOf } from './assistant-catalog';
import type { ResolvedFilters } from './assistant-filters';

type LatestCalculation = AssistantPlanningV1['latestCalculation'];
type PlanningOrigin = Pick<
  NonNullable<AssistantPlanningV1['planning']>,
  'calculatedAt' | 'isFromLatestCalculation' | 'hasScenarioChanged' | 'manualAdjustmentCount'
>;
type Verdict = Pick<NonNullable<LatestCalculation>, 'state' | 'message'>;
type Shift = SchedulingProblemV1['shifts'][number];

export function describeLatestCalculation({ latestAttempt }: CurrentPlanning): LatestCalculation {
  if (latestAttempt === undefined) {
    return null;
  }
  const { createdAt, finishedAt, problem } = latestAttempt;
  return {
    ...verdictOf(latestAttempt),
    launchedAt: atSite(createdAt, problem.timeZone),
    finishedAt: finishedAt === undefined ? null : atSite(finishedAt, problem.timeZone),
  };
}

function verdictOf(attempt: ScheduleGeneration): Verdict {
  if (attempt.status === 'QUEUED' || attempt.status === 'RUNNING') {
    return { state: 'IN_PROGRESS', message: 'Le calcul est en cours.' };
  }
  if (attempt.status === 'FAILED') {
    return { state: 'FAILED', message: 'Le calcul est tombé en panne avant de conclure.' };
  }
  if (scheduleOf(attempt) !== undefined) {
    return { state: 'PLANNING_FOUND', message: 'Le calcul a donné un planning.' };
  }
  return { state: 'NO_PLANNING_FOUND', message: messageWithoutPlanning(attempt) };
}

function messageWithoutPlanning({ outcome }: ScheduleGeneration): string {
  switch (outcome?.result.status) {
    case 'INFEASIBLE':
      return 'Aucun planning ne respecte les règles pour cette semaine.';
    case 'UNKNOWN':
      return 'Le délai de calcul est atteint sans solution trouvée.';
    case 'CANCELLED':
      return 'Le calcul a été annulé.';
    default:
      return 'Le résultat du calcul est indisponible.';
  }
}

export function describeOrigin(
  { generation, adjusted, hasScenarioChanged }: CurrentPlanningVersion,
  latestAttempt: ScheduleGeneration | undefined,
): PlanningOrigin {
  const calculatedAt = generation.finishedAt ?? generation.createdAt;
  return {
    calculatedAt: atSite(calculatedAt, generation.problem.timeZone),
    isFromLatestCalculation: latestAttempt?.id === generation.id,
    hasScenarioChanged,
    manualAdjustmentCount: adjusted.adjustments.length,
  };
}

/** Les créneaux du calcul, pour le jour et le poste demandés. */
export function shiftsMatching(
  { generation }: CurrentPlanningVersion,
  { day, positionId }: Pick<ResolvedFilters, 'day' | 'positionId'>,
): Shift[] {
  return generation.problem.shifts.filter(
    (shift) =>
      (day === undefined || shift.date === day) &&
      (positionId === undefined || shift.positionId === positionId),
  );
}

export function describeShift(shift: Shift, catalog: AssistantCatalog) {
  return {
    date: shift.date,
    shiftTemplate: designationOf(shift.shiftTemplateId, catalog.shiftTemplateLabels),
    position: designationOf(shift.positionId, catalog.positionNames),
    startsAt: shift.startsAt,
    endsAt: shift.endsAt,
  };
}

/** `2026-12-29T06:00:00+01:00` : l'heure lue sur le site, et l'instant sans ambiguïté. */
export function atSite(instant: Temporal.Instant, timeZone: string): string {
  return instant
    .toZonedDateTimeISO(timeZone)
    .toString({ timeZoneName: 'never', smallestUnit: 'second' });
}
