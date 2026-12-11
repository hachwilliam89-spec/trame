import type { ScheduleGenerationV1, SchedulingRuleV1 } from '@trame/shared/contracts/scheduling';
import { durationLabel, shortDayLabel } from '../calendar';
import type { AssignmentChanges } from './assignment-changes';
import { inputChanges, ruleChanges, type RuleChange } from './changed-inputs';
import { exclusionReasonLabel } from './changed-people';
import type { ComparedShift, GenerationPair } from './generation-pair';
import { plannedMinutesOf } from './hours-changes';

type ProblemEmployee = ScheduleGenerationV1['problem']['employees'][number];
type ExclusionReason = ScheduleGenerationV1['excludedEmployees'][number]['reason'];
type GenerationWarning = NonNullable<ScheduleGenerationV1['warnings']>[number];

/**
 * Ce que les faits lisent des deux instantanés, indexé une fois pour toute la comparaison. Un fait
 * compare des valeurs que le planning affiche déjà : il ne réévalue jamais une règle (règle 5).
 */
export interface FactIndex {
  pair: GenerationPair;
  employeesAfter: Map<string, ProblemEmployee>;
  exclusionsAfter: Map<string, ExclusionReason>;
  warningsByShiftId: Map<string, GenerationWarning>;
  minutesBefore: Map<string, number>;
  weeklyMaximumBefore: number;
  weeklyMaximumAfter: number;
}

export function factIndex(pair: GenerationPair): FactIndex {
  const after = pair.after.generation;
  return {
    pair,
    employeesAfter: new Map(after.problem.employees.map((employee) => [employee.id, employee])),
    exclusionsAfter: new Map(
      after.excludedEmployees.map((excluded) => [excluded.employeeId, excluded.reason]),
    ),
    warningsByShiftId: new Map((after.warnings ?? []).map((warning) => [warning.shiftId, warning])),
    minutesBefore: plannedMinutesOf(pair.before.facts),
    weeklyMaximumBefore: pair.before.facts.weeklyScaleMinutes,
    weeklyMaximumAfter: pair.after.facts.weeklyScaleMinutes,
  };
}

/** Les faits d'une affectation que ce salarié perd, lus dans les deux instantanés. */
export function lostAssignmentFacts(
  index: FactIndex,
  employeeId: string,
  compared: ComparedShift,
): string[] {
  const exclusion = index.exclusionsAfter.get(employeeId);
  // Hors du calcul, le salarié perd toutes ses affectations : son motif suffit à chacune.
  if (exclusion !== undefined) return [`Hors du calcul : ${exclusionReasonLabel(exclusion)}`];
  const facts = [
    absenceFact(index, employeeId, compared),
    needFact(compared),
    slotHoursFact(compared),
    licenceFact(index, employeeId, compared),
    weeklyMaximumFact(index, employeeId),
    warningFact(index, compared),
  ];
  return facts.filter(isFact);
}

/** Les faits d'une affectation que ce salarié gagne. */
export function gainedAssignmentFacts(compared: ComparedShift): string[] {
  return [needFact(compared), slotHoursFact(compared)].filter(isFact);
}

/**
 * « Aucune affectation ne change », et pourquoi quand seules des règles ont changé : le moteur a
 * alors vérifié le planning d'avant lui-même sous les nouvelles règles.
 */
export function unchangedAssignmentsFact(
  pair: GenerationPair,
  changes: AssignmentChanges,
): string | undefined {
  if (changes.employees.length > 0) return undefined;
  const rules = ruleChanges(pair);
  if (!previousPlanningChecked(pair, rules)) return 'Aucune affectation ne change';
  return `Aucune affectation ne change : le planning d’avant respecte déjà ${respectedRules(rules)}, vérifié par le moteur`;
}

/**
 * Le planning d'après ne recopie celui d'avant que si seules des règles diffèrent : une autre
 * donnée, comme un créneau raccourci, change ce que les mêmes affectations représentent. Encore
 * faut-il que le moteur l'ait prouvé, OPTIMAL ou FEASIBLE : un calcul arrêté ne prouve rien
 * (ADR-0020).
 */
function previousPlanningChecked(pair: GenerationPair, rules: readonly RuleChange[]): boolean {
  if (rules.length === 0) return false;
  // `inputChanges` compte une ligne par règle changée : toute ligne de plus est une autre donnée.
  if (inputChanges(pair).items.length > rules.length) return false;
  const status = pair.after.generation.outcome?.result.status;
  return status === 'OPTIMAL' || status === 'FEASIBLE';
}

function isFact(fact: string | undefined): fact is string {
  return fact !== undefined;
}

/** Une indisponibilité d'après chevauche le créneau perdu (`INDISPONIBILITE`). */
function absenceFact(
  index: FactIndex,
  employeeId: string,
  compared: ComparedShift,
): string | undefined {
  const shift = compared.before?.shift;
  const employee = index.employeesAfter.get(employeeId);
  if (shift === undefined || employee === undefined) return undefined;
  const start = Date.parse(shift.startsAt);
  const end = Date.parse(shift.endsAt);
  const overlaps = employee.unavailabilities.some(
    (period) => Date.parse(period.startsAt) < end && Date.parse(period.endsAt) > start,
  );
  return overlaps ? 'Absent ce jour' : undefined;
}

function needFact(compared: ComparedShift): string | undefined {
  const before = compared.before?.shift.requiredCount ?? 0;
  const after = compared.after?.shift.requiredCount ?? 0;
  if (before === after) return undefined;
  if (after === 0) return 'Besoin supprimé';
  if (before === 0) return 'Besoin ajouté';
  return `Besoin passé de ${before} à ${after}`;
}

function slotHoursFact(compared: ComparedShift): string | undefined {
  const before = compared.before;
  const after = compared.after;
  if (before === undefined || after === undefined || before.hours === after.hours) return undefined;
  return `Horaires changés : ${after.kind.label.toLocaleLowerCase('fr')} ${after.hours}`;
}

/** Une habilitation exigée par le poste échoit avant le jour du créneau. */
function licenceFact(
  index: FactIndex,
  employeeId: string,
  compared: ComparedShift,
): string | undefined {
  const employee = index.employeesAfter.get(employeeId);
  if (employee === undefined) return undefined;
  const shift = compared.named.shift;
  for (const skillId of shift.requiredSkillIds) {
    const held = employee.qualifications.find((qualification) => qualification.skillId === skillId);
    // `expiresOn` est le dernier jour valide : l'habilitation tient encore ce jour-là.
    const expiresOn = held?.expiresOn ?? null;
    if (expiresOn === null || expiresOn >= shift.date) continue;
    const name = index.pair.after.facts.skillNameOf(skillId);
    return `${name} échu le ${shortDayLabel(expiresOn)}`;
  }
  return undefined;
}

/** Le plafond hebdomadaire baisse sous les heures que le salarié faisait avant. */
function weeklyMaximumFact(index: FactIndex, employeeId: string): string | undefined {
  const maximum = index.weeklyMaximumAfter;
  if (maximum >= index.weeklyMaximumBefore) return undefined;
  const minutes = index.minutesBefore.get(employeeId) ?? 0;
  if (minutes <= maximum) return undefined;
  return `${durationLabel(minutes)} avant, au-dessus du nouveau maximum de ${durationLabel(maximum)}`;
}

/** L'avertissement relevé au lancement (US-094) : personne ne peut tenir ce créneau. */
function warningFact(index: FactIndex, compared: ComparedShift): string | undefined {
  const shiftId = compared.after?.shift.id;
  if (shiftId === undefined) return undefined;
  const warning = index.warningsByShiftId.get(shiftId);
  if (warning === undefined) return undefined;
  return `${durationLabel(warning.effectiveMinutes)} effectives pour ${durationLabel(warning.maximumMinutes)} au plus par jour : personne ne peut tenir ce créneau`;
}

function respectedRules(rules: readonly RuleChange[]): string {
  const only = rules.length === 1 ? rules[0] : undefined;
  if (only?.after === undefined) return 'les nouvelles règles';
  return respectedValue(only.after);
}

function respectedValue(rule: SchedulingRuleV1): string {
  switch (rule.id) {
    case 'REPOS_QUOTIDIEN_MIN':
      return `${durationLabel(rule.minimumMinutes)} de repos`;
    case 'DUREE_QUOTIDIENNE_MAX':
      return `au plus ${durationLabel(rule.maximumMinutes)} de travail effectif par jour`;
    case 'DUREE_HEBDOMADAIRE_MAX':
      return `au plus ${durationLabel(rule.maximumMinutes)} de travail effectif par semaine`;
    default:
      return 'la nouvelle règle';
  }
}
