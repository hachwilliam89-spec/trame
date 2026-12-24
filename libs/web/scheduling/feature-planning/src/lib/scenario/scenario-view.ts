import type { AdjustableRuleIdV1, SiteRuleParametersV1 } from '@trame/shared/contracts/rules';
import {
  needCell,
  needKey,
  type NeedCell,
  type PlanningCatalog,
  type SaveRefusal,
  type ScenarioModification,
  type ScenarioValues,
} from '@trame/web/scheduling/data-access';
import { durationLabel, shortDayLabel, weekDays } from '../calendar';

/** Un jour de la semaine dans le choix du jour, marqué quand un de ses besoins est modifié. */
export interface NeedDay {
  date: string;
  /** `Samedi 12`, suivi de `, modifié` le cas échéant. */
  name: string;
  /** `Sam`. */
  shortName: string;
  dayOfMonth: number;
  isModified: boolean;
}

/** Une valeur réglée par les boutons − et +. */
export interface StepperRow {
  key: string;
  label: string;
  /** `Cariste, Matin, sam. 12` : le réglage se lit seul au lecteur d'écran. */
  groupLabel: string;
  value: number;
  valueLabel: string;
  /** `avant : 3` ; vide sans modification. */
  previousLabel: string;
  /** Limite légale et référence ; vide pour un besoin. */
  detail: string;
  minimum: number;
  maximum: number;
  step: number;
}

export interface NeedGroup {
  shiftTemplateId: string;
  label: string;
  rows: StepperRow[];
}

/** Une ligne de « Modifications depuis le calcul ». */
export interface ModificationLine {
  key: string;
  kind: ScenarioModification['kind'];
  text: string;
  /** La valeur du planning affiché, que « Rétablir » enregistre. */
  before: number;
}

/** Des valeurs qui n'ont pas été enregistrées, et ce que l'utilisateur peut faire. */
export interface RefusalNotice {
  title: string;
  text: string;
  /** Absent quand renvoyer la même valeur ne peut pas aboutir. */
  actionLabel: string | undefined;
}

const LARGEST_NEED = 999;
const HALF_HOUR = 30;
const HOUR = 60;

/** Les règles réglables, dans l'ordre de la maquette : de la semaine à la journée. */
const RULES: { id: AdjustableRuleIdV1; label: string; step: number }[] = [
  { id: 'DUREE_HEBDOMADAIRE_MAX', label: 'Durée maximale par semaine', step: HOUR },
  { id: 'DUREE_QUOTIDIENNE_MAX', label: 'Durée maximale par jour', step: HALF_HOUR },
  { id: 'REPOS_QUOTIDIEN_MIN', label: 'Repos entre deux journées', step: HALF_HOUR },
];

const LOCKED_RULE_LABELS: Record<string, string> = {
  HABILITATION_REQUISE: 'Habilitation requise pour le poste',
  UN_SEUL_SHIFT: 'Un seul créneau à la fois',
  VOLUME_CONTRACTUEL: 'Volume prévu au contrat',
  INDISPONIBILITE: 'Indisponibilité pendant une absence',
};

export function needDays(weekStartsOn: string, modifications: ScenarioModification[]): NeedDay[] {
  const modifiedDates = new Set<string>();
  for (const modification of modifications) {
    if (modification.kind === 'need') modifiedDates.add(modification.cell.date);
  }
  return weekDays(weekStartsOn).map((day) => ({
    date: day.date,
    name: `${day.name} ${day.dayOfMonth}${modifiedDates.has(day.date) ? ', modifié' : ''}`,
    shortName: day.name.slice(0, 3),
    dayOfMonth: day.dayOfMonth,
    isModified: modifiedDates.has(day.date),
  }));
}

/** Tous les postes de tous les créneaux du jour : une case sans besoin vaut 0 et peut en recevoir. */
export function needGroups(
  date: string,
  catalog: PlanningCatalog,
  values: ScenarioValues,
  modifications: ScenarioModification[],
): NeedGroup[] {
  return orderedTemplates(catalog).map((template) => ({
    shiftTemplateId: template.id,
    label: template.label,
    rows: catalog.positions.map((position) => {
      const key = needKey({ date, shiftTemplateId: template.id, positionId: position.id });
      const value = values.get(key) ?? 0;
      const before = previousValue(modifications, key);
      return {
        key,
        label: position.name,
        groupLabel: `${position.name}, ${template.label}, ${shortDayLabel(date)}`,
        value,
        valueLabel: String(value),
        previousLabel: before === undefined ? '' : `avant : ${before}`,
        detail: '',
        minimum: 0,
        maximum: LARGEST_NEED,
        step: 1,
      };
    }),
  }));
}

/** Les bornes viennent de l'API : une règle peut être plus stricte que la loi, jamais plus souple. */
export function ruleRows(
  parameters: SiteRuleParametersV1,
  values: ScenarioValues,
  modifications: ScenarioModification[],
): StepperRow[] {
  const rows: StepperRow[] = [];
  for (const { id, label, step } of RULES) {
    const rule = parameters.rules.find((candidate) => candidate.id === id);
    if (rule === undefined) continue;
    const value = values.get(id) ?? rule.minutes;
    const before = previousValue(modifications, id);
    rows.push({
      key: id,
      label,
      groupLabel: label,
      value,
      valueLabel: durationLabel(value),
      previousLabel: before === undefined ? '' : `avant : ${durationLabel(before)}`,
      detail: legalLimitLabel(rule),
      minimum: rule.minimumMinutes,
      maximum: rule.maximumMinutes,
      step,
    });
  }
  return rows;
}

export function lockedRuleLabels(parameters: SiteRuleParametersV1): string[] {
  return parameters.lockedRules.map((id) => LOCKED_RULE_LABELS[id] ?? id);
}

/** Les besoins par jour, créneau puis poste, et les règles ensuite. */
export function modificationLines(
  modifications: ScenarioModification[],
  catalog: PlanningCatalog,
): ModificationLine[] {
  const ordered = [...modifications].sort((left, right) =>
    sortKey(left, catalog).localeCompare(sortKey(right, catalog)),
  );
  return ordered.map((modification) => {
    const { kind, key, before, after } = modification;
    const name = valueName(kind, key, catalog);
    const change = `${valueLabel(kind, before)} → ${valueLabel(kind, after)}`;
    return { key, kind, text: `${name} : ${change}`, before };
  });
}

export function refusalNotice(
  kind: ScenarioModification['kind'],
  refusal: SaveRefusal,
  catalog: PlanningCatalog,
): RefusalNotice {
  const refused: string[] = [];
  for (const [key, value] of refusal.values) {
    refused.push(`${valueName(kind, key, catalog)} : ${valueLabel(kind, value)}`);
  }
  const values = refused.join(' ; ');
  switch (refusal.reason) {
    case 'conflict':
      return {
        title: `${kind === 'need' ? 'Ces besoins' : 'Ces règles'} ont changé entre-temps.`,
        text: `Votre dernière valeur (${values}) n’a pas été enregistrée. Les valeurs actuelles sont affichées.`,
        actionLabel: 'Remettre ma valeur',
      };
    case 'refused':
      return {
        title: 'Cette valeur n’est pas acceptée.',
        text: `La valeur enregistrée ne change pas (${values}).`,
        actionLabel: undefined,
      };
    case 'failed':
      return {
        title: 'La modification n’est pas enregistrée.',
        text: `Elle ne compte pas dans le prochain calcul (${values}).`,
        actionLabel: 'Réessayer',
      };
  }
}

function legalLimitLabel(rule: SiteRuleParametersV1['rules'][number]): string {
  const bound = rule.legalLimitKind === 'MINIMUM' ? 'au moins' : 'au plus';
  return `Loi : ${durationLabel(rule.legalLimitMinutes)} ${bound} (${rule.legalReference})`;
}

function previousValue(modifications: ScenarioModification[], key: string): number | undefined {
  return modifications.find((modification) => modification.key === key)?.before;
}

function valueName(
  kind: ScenarioModification['kind'],
  key: string,
  catalog: PlanningCatalog,
): string {
  if (kind === 'rule') return RULES.find((rule) => rule.id === key)?.label ?? key;
  return needName(needCell(key), catalog);
}

/** `Cariste, sam. 12 matin`. */
function needName(cell: NeedCell, catalog: PlanningCatalog): string {
  const position = catalog.positions.find((candidate) => candidate.id === cell.positionId);
  const template = catalog.shiftTemplates.find(
    (candidate) => candidate.id === cell.shiftTemplateId,
  );
  const slotName = (template?.label ?? 'créneau inconnu').toLocaleLowerCase('fr');
  return `${position?.name ?? 'Poste inconnu'}, ${shortDayLabel(cell.date)} ${slotName}`;
}

function valueLabel(kind: ScenarioModification['kind'], value: number): string {
  return kind === 'rule' ? durationLabel(value) : String(value);
}

/** Une clé qui se trie comme la liste se lit ; les rangs ont une largeur fixe. */
function sortKey(modification: ScenarioModification, catalog: PlanningCatalog): string {
  if (modification.kind === 'rule') {
    return `2/${RULES.findIndex((rule) => rule.id === modification.key)}`;
  }
  const { date, shiftTemplateId, positionId } = modification.cell;
  const slotRank = orderedTemplates(catalog).findIndex(({ id }) => id === shiftTemplateId);
  const positionRank = catalog.positions.findIndex(({ id }) => id === positionId);
  return ['1', date, rankLabel(slotRank), rankLabel(positionRank)].join('/');
}

function rankLabel(rank: number): string {
  return String(rank).padStart(4, '0');
}

function orderedTemplates(catalog: PlanningCatalog): PlanningCatalog['shiftTemplates'] {
  return [...catalog.shiftTemplates].sort((left, right) =>
    left.startTime.localeCompare(right.startTime),
  );
}
