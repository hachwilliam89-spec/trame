import type { ScheduleGenerationV1, SchedulingRuleV1 } from '@trame/shared/contracts/scheduling';
import {
  dateOf,
  personId,
  positionId,
  templateId,
  type Person,
  type Position,
  type Slot,
} from './demo-week.fixture';

/*
 * Modifications de la semaine 50 pour les tests de la comparaison (US-095). Chacune rend une
 * nouvelle génération : celle qu'elle reçoit reste intacte.
 */

type ProblemEmployee = ScheduleGenerationV1['problem']['employees'][number];
type ProblemShift = ScheduleGenerationV1['problem']['shifts'][number];
type ExclusionReason = ScheduleGenerationV1['excludedEmployees'][number]['reason'];

const MINUTE_IN_MILLISECONDS = 60_000;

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

/** La règle n'est plus vérifiée par ce calcul. */
export function withoutRule(
  generation: ScheduleGenerationV1,
  ruleId: SchedulingRuleV1['id'],
): ScheduleGenerationV1 {
  const rules = generation.problem.rules.filter((current) => current.id !== ruleId);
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

/** Le poste exige ces habilitations sur tous ses créneaux, comme le site les fixe. */
export function withRequiredSkills(
  generation: ScheduleGenerationV1,
  position: Position,
  requiredSkillIds: string[],
): ScheduleGenerationV1 {
  const shifts = generation.problem.shifts.map((shift) =>
    shift.positionId === positionId(position) ? { ...shift, requiredSkillIds } : shift,
  );
  return { ...generation, problem: { ...generation.problem, shifts } };
}

/** Le salarié laissé hors du calcul : il n'est plus dans le problème (US-033). */
export function withExcluded(
  generation: ScheduleGenerationV1,
  person: Person,
  reason: ExclusionReason,
): ScheduleGenerationV1 {
  const excluded = withoutEmployee(generation, person);
  const employeeId = personId(person);
  return {
    ...excluded,
    excludedEmployees: [...excluded.excludedEmployees, { employeeId, reason }],
  };
}

/** Le salarié ne fait pas partie du site cette semaine-là : ni calculé, ni écarté. */
export function withoutEmployee(
  generation: ScheduleGenerationV1,
  person: Person,
): ScheduleGenerationV1 {
  const employeeId = personId(person);
  const employees = generation.problem.employees.filter((employee) => employee.id !== employeeId);
  const excludedEmployees = generation.excludedEmployees.filter(
    (excluded) => excluded.employeeId !== employeeId,
  );
  return { ...generation, problem: { ...generation.problem, employees }, excludedEmployees };
}

/**
 * Le créneau type finit plus tard, tous les jours : `extraMinutes` de plus d'amplitude et de temps
 * effectif. Sa pause ne bouge pas.
 */
export function withLongerSlot(
  generation: ScheduleGenerationV1,
  slot: Slot,
  extraMinutes: number,
): ScheduleGenerationV1 {
  return withSlotShifts(generation, slot, (shift) => ({
    ...shift,
    endsAt: later(shift.endsAt, extraMinutes),
    effectiveMinutes: shift.effectiveMinutes + extraMinutes,
  }));
}

/** La pause du créneau type est décalée, à durée égale : horaires et temps effectif ne changent pas. */
export function withBreakMoved(
  generation: ScheduleGenerationV1,
  slot: Slot,
  minutes: number,
): ScheduleGenerationV1 {
  return withSlotShifts(generation, slot, (shift) => ({
    ...shift,
    breaks: (shift.breaks ?? []).map((pause) => ({
      startsAt: later(pause.startsAt, minutes),
      endsAt: later(pause.endsAt, minutes),
    })),
  }));
}

/** Le créneau type, sans pause : toute son amplitude est du temps effectif. */
export function withoutPause(generation: ScheduleGenerationV1, slot: Slot): ScheduleGenerationV1 {
  return withSlotShifts(generation, slot, (shift) => ({
    ...shift,
    effectiveMinutes:
      (Date.parse(shift.endsAt) - Date.parse(shift.startsAt)) / MINUTE_IN_MILLISECONDS,
    breaks: [],
  }));
}

/** Une génération plus ancienne, calculée avant que l'instantané ne garde les pauses (US-094). */
export function withoutBreaks(generation: ScheduleGenerationV1): ScheduleGenerationV1 {
  const shifts = generation.problem.shifts.map((shift) => {
    const withoutPauses: ProblemShift = { ...shift };
    delete withoutPauses.breaks;
    return withoutPauses;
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

/** Le calcul arrêté avant toute preuve (ADR-0020) : son meilleur planning reste lisible. */
export function cancelled(generation: ScheduleGenerationV1): ScheduleGenerationV1 {
  const outcome = generation.outcome;
  if (outcome === undefined || outcome.result.schedule === null) return generation;
  const result = { status: 'CANCELLED' as const, schedule: outcome.result.schedule };
  return { ...generation, outcome: { ...outcome, result } };
}

/** Un planning trouvé sans preuve d'optimum : la limite de temps est atteinte (ADR-0020). */
export function feasible(generation: ScheduleGenerationV1): ScheduleGenerationV1 {
  const outcome = generation.outcome;
  if (outcome === undefined || outcome.result.schedule === null) return generation;
  const result = { status: 'FEASIBLE' as const, schedule: outcome.result.schedule };
  return { ...generation, outcome: { ...outcome, result } };
}

/** Aucun planning : contradiction prouvée, ou délai atteint sans solution (ADR-0020). */
export function withoutSchedule(
  generation: ScheduleGenerationV1,
  status: 'INFEASIBLE' | 'UNKNOWN',
): ScheduleGenerationV1 {
  const outcome = generation.outcome;
  if (outcome === undefined) return generation;
  return { ...generation, outcome: { ...outcome, result: { status, schedule: null } } };
}

/** Un calcul dont le moteur n'a pas rendu de résultat : en attente, en cours ou en échec. */
export function unfinished(
  generation: ScheduleGenerationV1,
  status: 'QUEUED' | 'RUNNING' | 'FAILED',
): ScheduleGenerationV1 {
  const withoutOutcome: ScheduleGenerationV1 = { ...generation, status };
  delete withoutOutcome.outcome;
  if (status === 'FAILED') withoutOutcome.failure = 'PROCESSING_FAILED';
  return withoutOutcome;
}

/** Le calcul a fini à cette heure de Paris, le jeudi 10 décembre : `calculatedAt(g, '14:25')`. */
export function calculatedAt(generation: ScheduleGenerationV1, time: string): ScheduleGenerationV1 {
  return { ...generation, finishedAt: new Date(`2026-12-10T${time}:00+01:00`).toISOString() };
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

function withSlotShifts(
  generation: ScheduleGenerationV1,
  slot: Slot,
  change: (shift: ProblemShift) => ProblemShift,
): ScheduleGenerationV1 {
  const slotTemplate = templateId(slot);
  const shifts = generation.problem.shifts.map((shift) =>
    shift.shiftTemplateId === slotTemplate ? change(shift) : shift,
  );
  return { ...generation, problem: { ...generation.problem, shifts } };
}

function later(instant: string, minutes: number): string {
  return new Date(Date.parse(instant) + minutes * MINUTE_IN_MILLISECONDS).toISOString();
}
