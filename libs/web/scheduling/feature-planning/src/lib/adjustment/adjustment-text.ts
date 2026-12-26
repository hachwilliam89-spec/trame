import type {
  AdjustmentCheckV1,
  AdjustmentViolationV1,
  ScheduleAdjustmentV1,
} from '@trame/shared/contracts/scheduling';
import { dayAndMonthLabel, durationLabel } from '../calendar';
import type { PlanningFacts } from '../planning-facts';
import { capitalized, slotName } from './open-places';

type RuleId = AdjustmentViolationV1['ruleId'];

/** La raison la plus simple à comprendre d'abord ; les autres sont seulement comptées. */
const REASON_ORDER: readonly RuleId[] = [
  'HABILITATION_REQUISE',
  'INDISPONIBILITE',
  'UN_SEUL_SHIFT',
  'REPOS_QUOTIDIEN_MIN',
  'DUREE_QUOTIDIENNE_MAX',
  'DUREE_HEBDOMADAIRE_MAX',
  'VOLUME_CONTRACTUEL',
];
/** La raison en deux mots, pour une case de la grille. */
const SHORT_REFUSALS: Record<RuleId, string> = {
  HABILITATION_REQUISE: 'Habilitation',
  INDISPONIBILITE: 'Absence',
  UN_SEUL_SHIFT: 'Déjà pris',
  REPOS_QUOTIDIEN_MIN: 'Repos trop court',
  DUREE_QUOTIDIENNE_MAX: 'Journée trop longue',
  DUREE_HEBDOMADAIRE_MAX: 'Trop d’heures',
  VOLUME_CONTRACTUEL: 'Trop d’heures',
};
const MINUTES_IN_HOUR = 60;
const UNKNOWN_SLOT = 'un créneau';

/** Les règles qui bloquent un ajustement, la première à citer en tête. */
export function blockingViolations(check: AdjustmentCheckV1): AdjustmentViolationV1[] {
  return check.violations
    .filter((violation) => violation.blocking)
    .sort((left, right) => REASON_ORDER.indexOf(left.ruleId) - REASON_ORDER.indexOf(right.ruleId));
}

export function shortRefusal(check: AdjustmentCheckV1): string {
  const [first] = blockingViolations(check);
  return first === undefined ? '' : SHORT_REFUSALS[first.ruleId];
}

/** `9 h 10 de repos entre lundi après-midi et mardi matin, 11 h au minimum · et 2 autres règles`. */
export function refusalReason(check: AdjustmentCheckV1, facts: PlanningFacts): string {
  const [first, ...others] = blockingViolations(check);
  if (first === undefined) return '';
  const cited = ruleOfPerson(first);
  const otherRules = new Set(others.map(ruleOfPerson).filter((rule) => rule !== cited)).size;
  const reason = violationText(first, facts);
  if (otherRules === 0) return reason;
  return `${reason} · et ${otherRules} autre${otherRules > 1 ? 's' : ''} règle${otherRules > 1 ? 's' : ''}`;
}

/** `Yanis Morel, 21 h sur 28 h au minimum`. */
export function hoursToCompleteText(
  violation: AdjustmentViolationV1,
  facts: PlanningFacts,
): string {
  const { measured, limit } = measureLabels(violation);
  return `${facts.nameOf(violation.employeeId)}, ${measured} sur ${limit} au minimum`;
}

/** `Yanis Morel passerait à 21 h. Son contrat en demande 28 h au minimum.` */
export function hoursWarning(
  { employeeId, measure }: AdjustmentViolationV1,
  facts: PlanningFacts,
): string | undefined {
  if (measure === null) return undefined;
  const { measuredMinutes, limitMinutes } = measure;
  return `${facts.nameOf(employeeId)} passerait à ${durationLabel(measuredMinutes)}. Son contrat en demande ${durationLabel(limitMinutes)} au minimum.`;
}

/** Une ligne pour chaque ajustement : `Mardi matin : Yanis Morel → Inès Fabre`. */
export function adjustmentLabel(adjustment: ScheduleAdjustmentV1, facts: PlanningFacts): string {
  const [removed, otherRemoved] = adjustment.removed;
  const [added] = adjustment.added;
  const slot = (shiftId: string) => slotNameOf(shiftId, facts);
  const name = (employeeId: string) => facts.nameOf(employeeId);
  if (removed === undefined) {
    if (added === undefined) return '';
    return `${capitalized(slot(added.shiftId))} : ${name(added.employeeId)}, ajout`;
  }
  if (otherRemoved !== undefined) {
    const first = `${name(removed.employeeId)} (${slot(removed.shiftId)})`;
    return `Échange : ${first} et ${name(otherRemoved.employeeId)} (${slot(otherRemoved.shiftId)})`;
  }
  if (added === undefined) {
    return `${capitalized(slot(removed.shiftId))} : ${name(removed.employeeId)}, retrait`;
  }
  if (added.employeeId === removed.employeeId) {
    return `${name(added.employeeId)} : ${slot(removed.shiftId)} → ${slot(added.shiftId)}`;
  }
  return `${capitalized(slot(removed.shiftId))} : ${name(removed.employeeId)} → ${name(added.employeeId)}`;
}

/** Les faits que le moteur a relevés, sans les recalculer. */
function violationText(violation: AdjustmentViolationV1, facts: PlanningFacts): string {
  const { measured, limit } = measureLabels(violation);
  const slots = violation.shiftIds.map((shiftId) => slotNameOf(shiftId, facts));
  switch (violation.ruleId) {
    case 'HABILITATION_REQUISE':
      return missingSkillsText(violation, facts);
    case 'INDISPONIBILITE':
      return `En absence ${slots.join(' et ')}`;
    case 'UN_SEUL_SHIFT':
      return capitalized(`${slots.join(' et ')} se chevauchent`);
    case 'REPOS_QUOTIDIEN_MIN':
      return `${measured} de repos entre ${slots.join(' et ')}, ${limit} au minimum`;
    case 'DUREE_QUOTIDIENNE_MAX':
      return `${measured} de travail ${dayNameOf(violation, facts)}, ${limit} au maximum`;
    case 'DUREE_HEBDOMADAIRE_MAX':
      return `${measured} dans la semaine, ${limit} au maximum`;
    case 'VOLUME_CONTRACTUEL':
      return `${measured} dans la semaine, son contrat s’arrête à ${limit}`;
  }
}

function missingSkillsText(violation: AdjustmentViolationV1, facts: PlanningFacts): string {
  const reasons = violation.missingSkills.map(({ skillId, expiredOn }) => {
    const skill = facts.skillNameOf(skillId);
    if (expiredOn === null) return `Sans ${skill}`;
    return `${skill} expirée depuis le ${dayAndMonthLabel(expiredOn)}`;
  });
  return reasons.join(', ');
}

function measureLabels({ measure }: AdjustmentViolationV1): { measured: string; limit: string } {
  return {
    measured: preciseDuration(measure?.measuredMinutes ?? 0),
    limit: preciseDuration(measure?.limitMinutes ?? 0),
  };
}

/** `10 min` plutôt que `0 h 10`. */
function preciseDuration(minutes: number): string {
  return minutes > 0 && minutes < MINUTES_IN_HOUR ? `${minutes} min` : durationLabel(minutes);
}

function ruleOfPerson(violation: AdjustmentViolationV1): string {
  return `${violation.ruleId}/${violation.employeeId}`;
}

function slotNameOf(shiftId: string, facts: PlanningFacts): string {
  const planned = facts.shifts.find((candidate) => candidate.shift.id === shiftId);
  return planned === undefined ? UNKNOWN_SLOT : slotName(planned);
}

function dayNameOf(violation: AdjustmentViolationV1, facts: PlanningFacts): string {
  const planned = facts.shifts.find(({ shift }) => violation.shiftIds.includes(shift.id));
  return planned?.day.name.toLocaleLowerCase('fr') ?? 'dans la journée';
}
