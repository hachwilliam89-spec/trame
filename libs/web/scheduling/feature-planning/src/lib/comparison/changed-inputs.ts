import type { SchedulingRuleV1 } from '@trame/shared/contracts/scheduling';
import { durationLabel } from '../calendar';
import type { PlannedShift } from '../planning-facts';
import { absenceInputs } from './changed-absences';
import { peopleInputs } from './changed-people';
import { slotHoursInputs } from './changed-slot-hours';
import type { GenerationPair } from './generation-pair';

/** Une donnée qui diffère entre les deux problèmes, telle que chaque calcul l'a reçue. */
export interface ChangedInput {
  /** La marque de l'écran : ajoutée, retirée ou modifiée. */
  nature: 'added' | 'removed' | 'changed';
  /** `Absence ajoutée`, `Besoin modifié`, `Règle modifiée`. */
  title: string;
  /** `Yanis Morel, absent le lun. 7 (journée)`, `Cariste · samedi 12 matin`, `Repos quotidien`. */
  subject: string;
  /** `7 h retranchées de son minimum`, `3 → 2`, `11 h → 12 h`. */
  change: string;
  /** `d’après le planning de 14 h 02` ; vide sans précision. */
  detail: string;
  /** Formulation de la donnée dans l’en-tête quand elle est seule à changer. */
  headline?: string;
}

export interface InputChanges {
  /**
   * Absences, besoins et habilitations exigées, horaires, règles, puis toute autre différence,
   * jamais masquée.
   */
  items: ChangedInput[];
  /** `1 donnée diffère`, `2 données diffèrent`, `Mêmes données pour les deux calculs`. */
  summary: string;
}

type RuleId = SchedulingRuleV1['id'];

/** Une règle présente d'un côté au moins, dont la valeur ou la présence change. */
export interface RuleChange {
  id: RuleId;
  before: SchedulingRuleV1 | undefined;
  after: SchedulingRuleV1 | undefined;
}

/** Les noms des règles dans la comparaison, dans l'ordre du cadrage (§6). */
const RULE_NAMES: Record<RuleId, string> = {
  HABILITATION_REQUISE: 'Habilitations exigées par le poste',
  UN_SEUL_SHIFT: 'Un seul créneau à la fois',
  REPOS_QUOTIDIEN_MIN: 'Repos quotidien',
  DUREE_QUOTIDIENNE_MAX: 'Durée quotidienne maximale',
  DUREE_HEBDOMADAIRE_MAX: 'Durée hebdomadaire maximale',
  VOLUME_CONTRACTUEL: 'Heures prévues au contrat',
  INDISPONIBILITE: 'Indisponibilités',
};

const NEED_TITLES = {
  added: 'Besoin ajouté',
  removed: 'Besoin supprimé',
  changed: 'Besoin modifié',
} as const;

type RequirementNature = 'added' | 'removed';

const REQUIREMENT_TEXTS = {
  added: { title: 'Habilitation exigée ajoutée', change: 'exigée par le poste' },
  removed: { title: 'Habilitation exigée retirée', change: 'plus exigée par le poste' },
} as const;

/** Une habilitation qu'un poste exige d'un côté seulement. */
interface RequirementChange {
  skillId: string;
  nature: RequirementNature;
}

/** Un poste dans un instantané : son nom, et les habilitations qu'il exige. */
interface PositionRequirements {
  positionName: string;
  skillIds: Set<string>;
}

/** Ce qui diffère entre les deux problèmes ; rien n'est relu dans les données actuelles du site. */
export function inputChanges(pair: GenerationPair): InputChanges {
  const items = [
    ...absenceInputs(pair),
    ...needInputs(pair),
    ...requirementInputs(pair),
    ...slotHoursInputs(pair),
    ...ruleChanges(pair).map(ruleInput),
    ...peopleInputs(pair),
  ];
  return { items, summary: summaryOf(items.length) };
}

/** Les règles dont la valeur change, ou qui ne sont vérifiées que d'un côté. */
export function ruleChanges(pair: GenerationPair): RuleChange[] {
  const before = new Map(pair.before.generation.problem.rules.map((rule) => [rule.id, rule]));
  const after = new Map(pair.after.generation.problem.rules.map((rule) => [rule.id, rule]));
  const changes: RuleChange[] = [];
  for (const id of Object.keys(RULE_NAMES) as RuleId[]) {
    const change = { id, before: before.get(id), after: after.get(id) };
    if (change.before === undefined && change.after === undefined) continue;
    if (sameRule(change.before, change.after)) continue;
    changes.push(change);
  }
  return changes;
}

function summaryOf(count: number): string {
  if (count === 0) return 'Mêmes données pour les deux calculs';
  return count === 1 ? '1 donnée diffère' : `${count} données diffèrent`;
}

/** Un besoin est le nombre requis d'une case ; une case absente d'un côté en requiert 0. */
function needInputs(pair: GenerationPair): ChangedInput[] {
  const items: ChangedInput[] = [];
  for (const compared of pair.shifts) {
    const before = compared.before?.shift.requiredCount ?? 0;
    const after = compared.after?.shift.requiredCount ?? 0;
    if (before === after) continue;
    const nature = natureOf(before, after);
    const named = compared.named;
    items.push({
      nature,
      title: NEED_TITLES[nature],
      subject: `${named.positionName} · ${datedSlotLabel(named)}`,
      change: `${before} → ${after}`,
      detail: '',
      headline: `Le besoin passe de ${before} à ${after} pour le poste ${named.positionName}, ${datedSlotLabel(named)}.`,
    });
  }
  return items;
}

/** `samedi 12 matin` : la ligne se lit seule, sans le tableau de la semaine. */
function datedSlotLabel(planned: PlannedShift): string {
  const dayName = planned.day.name.toLocaleLowerCase('fr');
  const slotName = planned.kind.label.toLocaleLowerCase('fr');
  return `${dayName} ${planned.day.dayOfMonth} ${slotName}`;
}

function natureOf(before: number, after: number): ChangedInput['nature'] {
  if (before === 0) return 'added';
  if (after === 0) return 'removed';
  return 'changed';
}

/**
 * Les habilitations qu'un poste exige, ajoutées ou retirées, dès qu'il figure dans les deux
 * instantanés, même à d'autres jours. Le poste les fixe pour tous ses créneaux
 * (`organization-planning.reader`) : une ligne par poste et par habilitation suffit.
 */
function requirementInputs(pair: GenerationPair): ChangedInput[] {
  const before = new Map<string, PositionRequirements>();
  const after = new Map<string, PositionRequirements>();
  for (const compared of pair.shifts) {
    addRequirements(before, compared.before);
    addRequirements(after, compared.after);
  }
  const items: ChangedInput[] = [];
  for (const [positionId, current] of after) {
    const previous = before.get(positionId);
    if (previous === undefined) continue;
    for (const change of requirementChanges(previous.skillIds, current.skillIds)) {
      items.push(requirementInput(pair, current.positionName, change));
    }
  }
  return items;
}

/** Les exigences de toutes les cases du poste, quels que soient leurs jours. */
function addRequirements(
  positions: Map<string, PositionRequirements>,
  planned: PlannedShift | undefined,
): void {
  if (planned === undefined) return;
  const positionId = planned.shift.positionId;
  const requirements = positions.get(positionId) ?? {
    positionName: planned.positionName,
    skillIds: new Set<string>(),
  };
  for (const skillId of planned.shift.requiredSkillIds) requirements.skillIds.add(skillId);
  positions.set(positionId, requirements);
}

function requirementChanges(
  previouslyRequired: ReadonlySet<string>,
  required: ReadonlySet<string>,
): RequirementChange[] {
  const changes: RequirementChange[] = [];
  for (const skillId of required) {
    if (!previouslyRequired.has(skillId)) changes.push({ skillId, nature: 'added' });
  }
  for (const skillId of previouslyRequired) {
    if (!required.has(skillId)) changes.push({ skillId, nature: 'removed' });
  }
  return changes;
}

/** `Cariste, CACES R489 catégorie 3 : plus exigée par le poste`. */
function requirementInput(
  pair: GenerationPair,
  positionName: string,
  requirement: RequirementChange,
): ChangedInput {
  const texts = REQUIREMENT_TEXTS[requirement.nature];
  return {
    nature: requirement.nature,
    title: texts.title,
    subject: `${positionName}, ${pair.after.facts.skillNameOf(requirement.skillId)}`,
    change: texts.change,
    detail: '',
  };
}

function ruleInput(change: RuleChange): ChangedInput {
  const subject = RULE_NAMES[change.id];
  if (change.before === undefined) {
    return {
      nature: 'added',
      title: 'Règle ajoutée',
      subject,
      change: valueLabel(change.after),
      detail: '',
    };
  }
  if (change.after === undefined) {
    return {
      nature: 'removed',
      title: 'Règle retirée',
      subject,
      change: 'plus vérifiée',
      detail: '',
    };
  }
  const values = `${valueLabel(change.before)} → ${valueLabel(change.after)}`;
  return {
    nature: 'changed',
    title: 'Règle modifiée',
    subject,
    change: values,
    detail: '',
    headline: ruleHeadline(change.after),
  };
}

function ruleHeadline(rule: SchedulingRuleV1): string {
  const subject =
    rule.id === 'REPOS_QUOTIDIEN_MIN'
      ? 'Le repos quotidien minimal'
      : `La ${RULE_NAMES[rule.id].toLocaleLowerCase('fr')}`;
  return `${subject} passe à ${valueLabel(rule)}.`;
}

function sameRule(
  before: SchedulingRuleV1 | undefined,
  after: SchedulingRuleV1 | undefined,
): boolean {
  if (before === undefined || after === undefined) return false;
  return minutesOf(before) === minutesOf(after);
}

/** La valeur d'une règle paramétrée ; une règle sans paramètre n'en a pas. */
function minutesOf(rule: SchedulingRuleV1 | undefined): number | undefined {
  if (rule === undefined) return undefined;
  if (rule.id === 'REPOS_QUOTIDIEN_MIN') return rule.minimumMinutes;
  if (rule.id === 'DUREE_QUOTIDIENNE_MAX' || rule.id === 'DUREE_HEBDOMADAIRE_MAX') {
    return rule.maximumMinutes;
  }
  return undefined;
}

function valueLabel(rule: SchedulingRuleV1 | undefined): string {
  const minutes = minutesOf(rule);
  return minutes === undefined ? 'vérifiée' : durationLabel(minutes);
}
