import type {
  AbsenceModification,
  AnyModification,
  PlanningCatalog,
} from '@trame/web/scheduling/data-access';
import { durationLabel } from '../calendar';
import { employeeName, periodLabel } from './absence-view';
import { orderedTemplates, ruleRank, valueLabel, valueName } from './scenario-view';
import { hoursChangeLabel } from './slot-view';

/** Une ligne de « Modifications depuis le calcul ». */
export interface ModificationLine {
  key: string;
  text: string;
  /** Faux quand le calcul ne garde pas la valeur à remettre. */
  canRestore: boolean;
  /** À lire avant de rétablir ; vide sinon. */
  note: string;
  modification: AnyModification;
}

/** Les absences, les besoins par jour, créneau puis poste, les horaires, et les règles. */
export function modificationLines(
  modifications: AnyModification[],
  catalog: PlanningCatalog,
  weekStartsOn: string,
  isReasonKnown: (absenceKey: string) => boolean,
): ModificationLine[] {
  const ordered = [...modifications].sort((left, right) =>
    sortKey(left, catalog).localeCompare(sortKey(right, catalog)),
  );
  return ordered.map((modification) => ({
    key: `${modification.kind}/${modification.key}`,
    text: modificationLabel(modification, catalog, weekStartsOn),
    canRestore: canRestore(modification),
    note: restoreNote(modification, isReasonKnown),
    modification,
  }));
}

function canRestore(modification: AnyModification): boolean {
  return modification.kind !== 'absence' || 'period' in modification;
}

/** L'instantané du calcul ne garde pas le motif d'une absence : le dire avant, pas après. */
function restoreNote(
  modification: AnyModification,
  isReasonKnown: (absenceKey: string) => boolean,
): string {
  const isDeletedAbsence = modification.kind === 'absence' && modification.change === 'deleted';
  if (!isDeletedAbsence || isReasonKnown(modification.key)) return '';
  return 'Motif d’origine non conservé : elle sera rétablie avec le motif « Autre ».';
}

function modificationLabel(
  modification: AnyModification,
  catalog: PlanningCatalog,
  weekStartsOn: string,
): string {
  switch (modification.kind) {
    case 'absence':
      return absenceLabel(modification, catalog, weekStartsOn);
    case 'slot': {
      const { key, before, after } = modification;
      const template = catalog.shiftTemplates.find(({ id }) => id === key);
      return `${template?.label ?? 'Créneau inconnu'} : ${hoursChangeLabel(before, after)}`;
    }
    case 'need':
    case 'rule': {
      const { kind, key, before, after } = modification;
      const change = `${valueLabel(kind, before)} → ${valueLabel(kind, after)}`;
      return `${valueName(kind, key, catalog)} : ${change}`;
    }
  }
}

function absenceLabel(
  modification: AbsenceModification,
  catalog: PlanningCatalog,
  weekStartsOn: string,
): string {
  if (modification.change === 'returned') {
    return `${employeeName(modification.employeeId, catalog)}, absence à valoriser supprimée`;
  }
  if (modification.change === 'revalued') {
    const { employeeId, before, after } = modification;
    const now = after === null ? 'à définir' : durationLabel(after);
    return `${employeeName(employeeId, catalog)}, heures d’absence : ${durationLabel(before)} → ${now}`;
  }
  const { period, change } = modification;
  const name = employeeName(period.employeeId, catalog);
  const when = periodLabel(period, catalog.site.timeZone, weekStartsOn);
  return change === 'declared' ? `${name}, absence ${when}` : `${name}, absence supprimée ${when}`;
}

/** Une clé qui se trie comme la liste se lit ; les rangs ont une largeur fixe. */
function sortKey(modification: AnyModification, catalog: PlanningCatalog): string {
  switch (modification.kind) {
    case 'absence': {
      const start = 'period' in modification ? Date.parse(modification.period.startsAt) : 0;
      return `0/${String(start).padStart(15, '0')}/${modification.key}`;
    }
    case 'need': {
      const { date, shiftTemplateId, positionId } = modification.cell;
      const positionRank = catalog.positions.findIndex(({ id }) => id === positionId);
      const slot = rankLabel(slotRank(shiftTemplateId, catalog));
      return ['1', date, slot, rankLabel(positionRank)].join('/');
    }
    case 'slot':
      return `2/${rankLabel(slotRank(modification.key, catalog))}`;
    case 'rule':
      return `3/${ruleRank(modification.key)}`;
  }
}

function slotRank(shiftTemplateId: string, catalog: PlanningCatalog): number {
  return orderedTemplates(catalog).findIndex(({ id }) => id === shiftTemplateId);
}

function rankLabel(rank: number): string {
  return String(rank).padStart(4, '0');
}
