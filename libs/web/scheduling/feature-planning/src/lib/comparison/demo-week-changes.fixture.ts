import type { ScheduleGenerationV1, SchedulingRuleV1 } from '@trame/shared/contracts/scheduling';
import { dateOf, personId, templateId, type Person, type Slot } from './demo-week.fixture';

/*
 * Modifications de la semaine 50 pour les tests de la comparaison (US-095). Chacune rend une
 * nouvelle génération : celle qu'elle reçoit reste intacte.
 */

type ProblemEmployee = ScheduleGenerationV1['problem']['employees'][number];
type ExclusionReason = ScheduleGenerationV1['excludedEmployees'][number]['reason'];

export interface Period {
  startsAt: string;
  endsAt: string;
}

/** Des journées entières à l'heure de Paris, du premier au dernier jour inclus (0 : lundi). */
export function wholeDays(firstDay: number, lastDay: number = firstDay): Period {
  return {
    startsAt: `${dateOf(firstDay)}T00:00:00+01:00`,
    endsAt: `${dateOf(lastDay + 1)}T00:00:00+01:00`,
  };
}

/** Une plage d'un jour, à l'heure de Paris : `hours(2, '08:00', '12:00')`. */
export function hours(day: number, from: string, until: string): Period {
  return {
    startsAt: `${dateOf(day)}T${from}:00+01:00`,
    endsAt: `${dateOf(day)}T${until}:00+01:00`,
  };
}

/**
 * Une absence, valorisée d'après le planning de référence (US-033) : ses minutes sont retranchées
 * du minimum du contrat.
 */
export function withAbsence(
  generation: ScheduleGenerationV1,
  person: Person,
  period: Period,
  absenceMinutes: number,
): ScheduleGenerationV1 {
  const employeeId = personId(person);
  const changed = withEmployee(generation, person, (employee) => ({
    ...employee,
    unavailabilities: [...employee.unavailabilities, period],
    contract: {
      ...employee.contract,
      absenceMinutes: employee.contract.absenceMinutes + absenceMinutes,
    },
  }));
  const valuation = {
    employeeId,
    absenceMinutes,
    method: 'REFERENCE_PLANNING' as const,
    // La génération d'avant des tests, quand celle-ci n'a pas encore de référence.
    referenceGenerationId: generation.referenceGenerationId ?? 'avant',
  };
  return { ...changed, absenceValuations: [...changed.absenceValuations, valuation] };
}

/** Le calcul au plus près d'une génération de référence (US-065). */
export function recalculatedFrom(
  generation: ScheduleGenerationV1,
  reference: ScheduleGenerationV1,
): ScheduleGenerationV1 {
  return { ...generation, referenceGenerationId: reference.id };
}

export function withRule(
  generation: ScheduleGenerationV1,
  rule: SchedulingRuleV1,
): ScheduleGenerationV1 {
  const rules = generation.problem.rules.map((current) =>
    current.id === rule.id ? rule : current,
  );
  return { ...generation, problem: { ...generation.problem, rules } };
}

export function withContract(
  generation: ScheduleGenerationV1,
  person: Person,
  bounds: { weeklyMinutesMin: number; weeklyMinutesMax: number },
): ScheduleGenerationV1 {
  return withEmployee(generation, person, (employee) => ({
    ...employee,
    contract: { ...employee.contract, ...bounds },
  }));
}

/** Toutes ses habilitations échoient ce jour-là, inclus ; `null` : sans échéance. */
export function withLicenceExpiring(
  generation: ScheduleGenerationV1,
  person: Person,
  expiresOn: string | null,
): ScheduleGenerationV1 {
  return withEmployee(generation, person, (employee) => ({
    ...employee,
    qualifications: employee.qualifications.map((qualification) => ({
      ...qualification,
      expiresOn,
    })),
  }));
}

/** Le salarié laissé hors du calcul : il n'est plus dans le problème (US-033). */
export function withExcluded(
  generation: ScheduleGenerationV1,
  person: Person,
  reason: ExclusionReason,
): ScheduleGenerationV1 {
  const employeeId = personId(person);
  const employees = generation.problem.employees.filter((employee) => employee.id !== employeeId);
  return {
    ...generation,
    problem: { ...generation.problem, employees },
    excludedEmployees: [...generation.excludedEmployees, { employeeId, reason }],
  };
}

/**
 * Le créneau type finit plus tard, tous les jours : `extraMinutes` de plus d'amplitude et de temps
 * effectif, avec une pause de 20 min en milieu de créneau.
 */
export function withLongerSlot(
  generation: ScheduleGenerationV1,
  slot: Slot,
  extraMinutes: number,
): ScheduleGenerationV1 {
  const slotTemplate = templateId(slot);
  const shifts = generation.problem.shifts.map((shift) => {
    if (shift.shiftTemplateId !== slotTemplate) return shift;
    const endsAt = new Date(Date.parse(shift.endsAt) + extraMinutes * 60_000).toISOString();
    const pauseStart = new Date(Date.parse(shift.startsAt) + 180 * 60_000).toISOString();
    const pauseEnd = new Date(Date.parse(shift.startsAt) + 200 * 60_000).toISOString();
    return {
      ...shift,
      endsAt,
      effectiveMinutes: shift.effectiveMinutes + extraMinutes,
      breaks: [{ startsAt: pauseStart, endsAt: pauseEnd }],
    };
  });
  return { ...generation, problem: { ...generation.problem, shifts } };
}

/** Le shift dépasse à lui seul la durée quotidienne maximale (US-094). */
export function withLongShiftWarning(
  generation: ScheduleGenerationV1,
  shiftIndex: number,
): ScheduleGenerationV1 {
  const shift = generation.problem.shifts[shiftIndex];
  if (shift === undefined) return generation;
  const warning = {
    code: 'SHIFT_LONGER_THAN_DAILY_MAXIMUM' as const,
    shiftId: shift.id,
    effectiveMinutes: 480,
    maximumMinutes: 420,
  };
  return { ...generation, warnings: [...(generation.warnings ?? []), warning] };
}

function withEmployee(
  generation: ScheduleGenerationV1,
  person: Person,
  change: (employee: ProblemEmployee) => ProblemEmployee,
): ScheduleGenerationV1 {
  const employeeId = personId(person);
  const employees = generation.problem.employees.map((employee) =>
    employee.id === employeeId ? change(employee) : employee,
  );
  return { ...generation, problem: { ...generation.problem, employees } };
}
