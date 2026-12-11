import type { SchedulingRuleV1 } from '@trame/shared/contracts/scheduling';
import { durationLabel } from '../calendar';
import type { PlannedShift } from '../planning-facts';
import { absenceInputs, peopleInputs } from './changed-people';
import { slotLabelOf } from './coverage-changes';
import type { GenerationPair } from './generation-pair';

/** Une donnée qui diffère entre les deux problèmes, telle que chaque calcul l'a reçue. */
export interface ChangedInput {
  /** La marque de l'écran : ajoutée, retirée ou modifiée. */
  nature: 'added' | 'removed' | 'changed';
  /** `Absence ajoutée`, `Besoin modifié`, `Règle modifiée`. */
  title: string;
  /** `Yanis Morel, absent le lun. 7 (journée)`, `Cariste · samedi matin`, `Repos quotidien`. */
  subject: string;
  /** `7 h retranchées de son minimum`, `3 → 2`, `11 h → 12 h`. */
  change: string;
  /** `d’après le planning de 14 h 02` ; vide sans précision. */
  detail: string;
}

export interface InputChanges {
  /** Absences, besoins, horaires, règles, puis toute autre différence, jamais masquée. */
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
  VOLUME_CONTRACTUEL: 'Volume contractuel',
  INDISPONIBILITE: 'Indisponibilités',
};

const NEED_TITLES = {
  added: 'Besoin ajouté',
  removed: 'Besoin supprimé',
  changed: 'Besoin modifié',
} as const;

/** Ce qui diffère entre les deux problèmes ; rien n'est relu dans les données actuelles du site. */
export function inputChanges(pair: GenerationPair): InputChanges {
  const items = [
    ...absenceInputs(pair),
    ...needInputs(pair),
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
      subject: `${named.positionName} · ${slotLabelOf(named).toLocaleLowerCase('fr')}`,
      change: `${before} → ${after}`,
      detail: '',
    });
  }
  return items;
}

function natureOf(before: number, after: number): ChangedInput['nature'] {
  if (before === 0) return 'added';
  if (after === 0) return 'removed';
  return 'changed';
}

/**
 * Les horaires d'un créneau type, comparés jour par jour : le créneau type les fixe pour tous
 * ses jours, une ligne suffit. Comparer le même jour évite de confondre un changement d'heure
 * avec une modification.
 */
function slotHoursInputs(pair: GenerationPair): ChangedInput[] {
  const items: ChangedInput[] = [];
  const reported = new Set<string>();
  for (const compared of pair.shifts) {
    const before = compared.before;
    const after = compared.after;
    if (before === undefined || after === undefined) continue;
    const templateId = after.shift.shiftTemplateId;
    if (reported.has(templateId) || sameSlotHours(before, after)) continue;
    reported.add(templateId);
    items.push({
      nature: 'changed',
      title: 'Horaires modifiés',
      subject: after.kind.label,
      change: `${before.hours} → ${after.hours}`,
      detail: slotDetail(before, after),
    });
  }
  return items;
}

function sameSlotHours(before: PlannedShift, after: PlannedShift): boolean {
  return (
    before.hours === after.hours &&
    before.shift.effectiveMinutes === after.shift.effectiveMinutes &&
    pauseMinutes(before) === pauseMinutes(after)
  );
}

/** `pause de 20 min, 7 h → 8 h effectives`. */
function slotDetail(before: PlannedShift, after: PlannedShift): string {
  const parts: string[] = [];
  const pauseBefore = pauseMinutes(before);
  const pauseAfter = pauseMinutes(after);
  if (pauseBefore > 0 && pauseBefore !== pauseAfter) {
    parts.push(`pause de ${minutesLabel(pauseBefore)} → ${minutesLabel(pauseAfter)}`);
  } else if (pauseAfter > 0) {
    parts.push(`pause de ${minutesLabel(pauseAfter)}`);
  }
  const effectiveBefore = before.shift.effectiveMinutes;
  const effectiveAfter = after.shift.effectiveMinutes;
  if (effectiveBefore !== effectiveAfter) {
    parts.push(`${durationLabel(effectiveBefore)} → ${durationLabel(effectiveAfter)} effectives`);
  }
  return parts.join(', ');
}

/** Une génération plus ancienne n'a pas gardé ses pauses : sans pause connue, 0. */
function pauseMinutes(planned: PlannedShift): number {
  let total = 0;
  for (const pause of planned.shift.breaks ?? []) {
    total += (Date.parse(pause.endsAt) - Date.parse(pause.startsAt)) / 60_000;
  }
  return total;
}

function minutesLabel(minutes: number): string {
  return minutes < 60 ? `${minutes} min` : durationLabel(minutes);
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
  return { nature: 'changed', title: 'Règle modifiée', subject, change: values, detail: '' };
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
