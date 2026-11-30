import type { PlannedShift, PlanningFacts } from './planning-facts';
import type { TeamRow } from './team-view';

/** Un groupe de la grille : un poste du site, ou les salariés sans affectation. */
export interface TeamGroup {
  /** Le poste, ou `none`. */
  key: string;
  title: string;
  rows: TeamRow[];
}

const WITHOUT_ASSIGNMENT = 'Sans affectation';
const LAST = Number.MAX_SAFE_INTEGER;

/**
 * Le poste qu'un salarié occupe le plus dans la semaine. Une égalité se départage par l'ordre des
 * postes du site, stable ; sans affectation : `undefined`.
 */
export function mainPositionOf(
  worked: readonly PlannedShift[],
  positionOrder: ReadonlyMap<string, number>,
): string | undefined {
  const counts = new Map<string, number>();
  for (const planned of worked) {
    const positionId = planned.shift.positionId;
    counts.set(positionId, (counts.get(positionId) ?? 0) + 1);
  }
  let main: string | undefined;
  for (const [positionId, count] of counts) {
    if (main === undefined || isPreferred(positionId, count, main, counts, positionOrder)) {
      main = positionId;
    }
  }
  return main;
}

function isPreferred(
  candidate: string,
  count: number,
  current: string,
  counts: ReadonlyMap<string, number>,
  positionOrder: ReadonlyMap<string, number>,
): boolean {
  const currentCount = counts.get(current) ?? 0;
  if (count !== currentCount) return count > currentCount;
  return (positionOrder.get(candidate) ?? LAST) < (positionOrder.get(current) ?? LAST);
}

/** Les groupes dans l'ordre des postes du site, « Sans affectation » en dernier. */
export function teamGroups(rows: readonly TeamRow[], facts: PlanningFacts): TeamGroup[] {
  const groups = new Map<string, TeamGroup>();
  for (const row of rows) {
    const key = row.groupPositionId ?? 'none';
    const group = groups.get(key) ?? { key, title: groupTitle(row), rows: [] };
    group.rows.push(row);
    groups.set(key, group);
  }
  const rank = (group: TeamGroup) => facts.positionOrder.get(group.key) ?? LAST;
  return [...groups.values()].sort((left, right) => rank(left) - rank(right));
}

function groupTitle(row: TeamRow): string {
  return row.groupPositionName ?? WITHOUT_ASSIGNMENT;
}
