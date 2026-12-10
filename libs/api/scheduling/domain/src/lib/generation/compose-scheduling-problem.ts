import type { GenerationAbsenceValuationV1, SchedulingProblemV1 } from '@trame/shared/contracts';
import type { ExcludedEmployee, GenerationWarning } from './schedule-generation';
import { schedulingRulesFor, shiftsLongerThanDailyMaximum } from './scheduling-rules';
import type {
  PlanningAbsence,
  PlanningContract,
  PlanningEmployee,
  PlanningShift,
  WeekPlanning,
} from './week-planning';

export class WeekMustStartOnMondayError extends Error {
  constructor() {
    super('La semaine commence un lundi.');
  }
}

export class NoCoverageNeedError extends Error {
  constructor() {
    super('Aucun besoin de couverture pour cette semaine.');
  }
}

const ISO_MONDAY = 1;
const DAYS_AFTER_MONDAY = 6;

export interface ComposedProblem {
  readonly problem: SchedulingProblemV1;
  readonly excludedEmployees: readonly ExcludedEmployee[];
  /** Valorisations des salariés du problème, gardées avec la génération. */
  readonly absenceValuations: readonly GenerationAbsenceValuationV1[];
  /** Faits relevés sur les données d'entrée, qui n'empêchent pas le calcul (US-094). */
  readonly warnings: readonly GenerationWarning[];
}

export function ensureWeekStartsOnMonday(weekStartsOn: Temporal.PlainDate): void {
  if (weekStartsOn.dayOfWeek !== ISO_MONDAY) {
    throw new WeekMustStartOnMondayError();
  }
}

/** Mode standard du cadrage §8 : la couverture seule. */
const STANDARD_OBJECTIVE: SchedulingProblemV1['objective'] = { mode: 'STANDARD' };

/**
 * L'instantané envoyé au moteur. Shifts et salariés sont triés : un même état des besoins et
 * des contrats donne toujours le même problème. `objective` vaut le mode standard, ou le mode
 * stable d'une génération de référence (US-065, `stableObjectiveFrom`).
 */
export function composeSchedulingProblem(
  planning: WeekPlanning,
  objective: SchedulingProblemV1['objective'] = STANDARD_OBJECTIVE,
): ComposedProblem {
  ensureWeekStartsOnMonday(planning.weekStartsOn);
  if (planning.shifts.length === 0) {
    throw new NoCoverageNeedError();
  }
  const weekEndsOn = planning.weekStartsOn.add({ days: DAYS_AFTER_MONDAY });
  const employees: SchedulingProblemV1['employees'] = [];
  const excludedEmployees: ExcludedEmployee[] = [];
  for (const employee of [...planning.employees].sort(byId)) {
    const contract = contractCoveringWeek(employee.contracts, planning.weekStartsOn, weekEndsOn);
    if (contract === undefined) {
      excludedEmployees.push({ employeeId: employee.id, reason: 'NO_CONTRACT_COVERING_WEEK' });
      continue;
    }
    // Son minimum ne serait ni juste entier, ni juste levé en silence (US-033).
    if (planning.employeesWithAbsenceToDefine.includes(employee.id)) {
      excludedEmployees.push({ employeeId: employee.id, reason: 'ABSENCE_VALUATION_TO_DEFINE' });
      continue;
    }
    employees.push(toProblemEmployee(employee, contract, planning));
  }
  const shifts = [...planning.shifts]
    .sort(byStartThenId)
    .map((shift) => toProblemShift(shift, planning.timeZone));
  return {
    problem: {
      weekStartsOn: planning.weekStartsOn.toString(),
      timeZone: planning.timeZone,
      shifts,
      employees,
      rules: schedulingRulesFor(planning.ruleLimits),
      objective,
    },
    excludedEmployees,
    absenceValuations: planning.absenceValuations.filter((valuation) =>
      employees.some((candidate) => candidate.id === valuation.employeeId),
    ),
    warnings: shiftsLongerThanDailyMaximum(shifts, planning.ruleLimits),
  };
}

/** Le contrat en vigueur du lundi au dimanche ; les contrats d'un salarié ne se chevauchent pas. */
function contractCoveringWeek(
  contracts: readonly PlanningContract[],
  weekStartsOn: Temporal.PlainDate,
  weekEndsOn: Temporal.PlainDate,
): PlanningContract | undefined {
  return contracts.find((contract) => {
    const startsBeforeTheWeek = Temporal.PlainDate.compare(contract.startsOn, weekStartsOn) <= 0;
    if (contract.endsOn === undefined) {
      return startsBeforeTheWeek;
    }
    const endsAfterTheWeek = Temporal.PlainDate.compare(contract.endsOn, weekEndsOn) >= 0;
    return startsBeforeTheWeek && endsAfterTheWeek;
  });
}

function toProblemEmployee(
  employee: PlanningEmployee,
  contract: PlanningContract,
  planning: WeekPlanning,
): SchedulingProblemV1['employees'][number] {
  const qualifications = employee.qualifications.map((qualification) => ({
    skillId: qualification.skillId,
    expiresOn: qualification.expiresOn?.toString() ?? null,
  }));
  const valuation = planning.absenceValuations.find(
    (candidate) => candidate.employeeId === employee.id,
  );
  return {
    id: employee.id,
    qualifications,
    unavailabilities: unavailabilitiesOf(employee.id, planning),
    contract: {
      weeklyMinutesMin: contract.weeklyMinutesMin,
      weeklyMinutesMax: contract.weeklyMinutesMax,
      absenceMinutes: valuation?.absenceMinutes ?? 0,
    },
  };
}

/**
 * Les absences du salarié qui chevauchent un créneau du problème, entières : une absence du lundi
 * suivant doit encore interdire un créneau du dimanche qui finit le lundi matin.
 */
function unavailabilitiesOf(
  employeeId: string,
  planning: WeekPlanning,
): SchedulingProblemV1['employees'][number]['unavailabilities'] {
  const unavailabilities: SchedulingProblemV1['employees'][number]['unavailabilities'] = [];
  for (const absence of planning.absences) {
    if (absence.employeeId === employeeId && overlapsAnyShift(absence, planning.shifts)) {
      unavailabilities.push({
        startsAt: withSiteOffset(absence.startsAt, planning.timeZone),
        endsAt: withSiteOffset(absence.endsAt, planning.timeZone),
      });
    }
  }
  return unavailabilities;
}

function overlapsAnyShift(absence: PlanningAbsence, shifts: readonly PlanningShift[]): boolean {
  return shifts.some(
    (shift) =>
      Temporal.Instant.compare(absence.startsAt, shift.endsAt) < 0 &&
      Temporal.Instant.compare(shift.startsAt, absence.endsAt) < 0,
  );
}

function toProblemShift(
  shift: PlanningShift,
  timeZone: string,
): SchedulingProblemV1['shifts'][number] {
  return {
    id: shiftId(shift),
    date: shift.date.toString(),
    shiftTemplateId: shift.shiftTemplateId,
    positionId: shift.positionId,
    startsAt: withSiteOffset(shift.startsAt, timeZone),
    endsAt: withSiteOffset(shift.endsAt, timeZone),
    effectiveMinutes: shift.effectiveMinutes,
    requiredSkillIds: [...shift.requiredSkillIds],
    requiredCount: shift.requiredCount,
    breaks: shift.breaks.map((shiftBreak) => ({
      startsAt: withSiteOffset(shiftBreak.startsAt, timeZone),
      endsAt: withSiteOffset(shiftBreak.endsAt, timeZone),
    })),
  };
}

/** Stable d'un calcul à l'autre : le jour, le créneau type et le poste désignent le besoin. */
function shiftId(shift: PlanningShift): string {
  return `${shift.date.toString()}/${shift.shiftTemplateId}/${shift.positionId}`;
}

/** `2026-11-23T06:00:00+01:00` : l'heure lue sur le site, et l'instant sans ambiguïté. */
function withSiteOffset(instant: Temporal.Instant, timeZone: string): string {
  return instant.toZonedDateTimeISO(timeZone).toString({ timeZoneName: 'never' });
}

function byId(first: PlanningEmployee, second: PlanningEmployee): number {
  return first.id.localeCompare(second.id);
}

function byStartThenId(first: PlanningShift, second: PlanningShift): number {
  const byStart = Temporal.Instant.compare(first.startsAt, second.startsAt);
  if (byStart !== 0) {
    return byStart;
  }
  return shiftId(first).localeCompare(shiftId(second));
}
