import type {
  AbsenceModification,
  AnyModification,
  PlanningCatalog,
} from '@trame/web/scheduling/data-access';
import { employeeName, periodLabel } from './absence-view';
import { orderedTemplates, ruleRank, valueLabel, valueName } from './scenario-view';
import { hoursChangeLabel } from './slot-view';

/** Une ligne de « Modifications depuis le calcul ». */
export interface ModificationLine {
  key: string;
  text: string;
  /** Faux quand le calcul ne garde pas la valeur à remettre. */
  canRestore: boolean;
  modification: AnyModification;
}

/** Les absences, les besoins par jour, créneau puis poste, les horaires, et les règles. */
export function modificationLines(
  modifications: AnyModification[],
  catalog: PlanningCatalog,
  weekStartsOn: string,
): ModificationLine[] {
  const ordered = [...modifications].sort((left, right) =>
    sortKey(left, catalog).localeCompare(sortKey(right, catalog)),
  );
  return ordered.map((modification) => ({
    key: `${modification.kind}/${modification.key}`,
    text: modificationLabel(modification, catalog, weekStartsOn),
    canRestore: modification.kind !== 'absence' || modification.change !== 'returned',
    modification,
  }));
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
  const { period, change } = modification;
  const name = employeeName(period.employeeId, catalog);
  const when = periodLabel(period, catalog.site.timeZone, weekStartsOn);
  return change === 'declared' ? `${name}, absence ${when}` : `${name}, absence supprimée ${when}`;
}

/** Une clé qui se trie comme la liste se lit ; les rangs ont une largeur fixe. */
function sortKey(modification: AnyModification, catalog: PlanningCatalog): string {
  switch (modification.kind) {
    case 'absence': {
      const isReturned = modification.change === 'returned';
      const start = isReturned ? 0 : Date.parse(modification.period.startsAt);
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
