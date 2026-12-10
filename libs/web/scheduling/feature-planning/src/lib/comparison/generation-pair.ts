import type { ScheduleGenerationV1 } from '@trame/shared/contracts/scheduling';
import type { PlanningCatalog } from '@trame/web/scheduling/data-access';
import { planningFacts, type PlannedShift, type PlanningFacts } from '../planning-facts';

/**
 * Une case de la semaine dans les deux instantanés : un jour, un créneau type et un poste. Elle se
 * retrouve par ces trois champs du shift, jamais par son identifiant, qui reste opaque pour le front.
 */
export interface ComparedShift {
  /** `2026-12-07/<créneau type>/<poste>`. */
  key: string;
  /** Le shift qui nomme la case : celui d'après, ou celui d'avant pour un besoin supprimé. */
  named: PlannedShift;
  /** `undefined` : le besoin n'existait pas avant. */
  before: PlannedShift | undefined;
  /** `undefined` : le besoin n'existe plus après. */
  after: PlannedShift | undefined;
}

/** Une génération et son index, construit une seule fois pour toute la comparaison. */
export interface PairedGeneration {
  generation: ScheduleGenerationV1;
  facts: PlanningFacts;
}

/** Deux générations de la même semaine, mises en regard case par case (US-095). */
export interface GenerationPair {
  before: PairedGeneration;
  after: PairedGeneration;
  /** Les cases des deux instantanés, dans l'ordre des jours, des créneaux, puis des postes. */
  shifts: ComparedShift[];
  /** Le nom au catalogue du site : l'instantané n'en garde aucun. */
  nameOf(employeeId: string): string;
}

/** Un salarié de l'instantané que le site ne connaît plus : il reste compté, sans nom. */
const REMOVED_EMPLOYEE = 'Salarié retiré du site';

export function generationPair(
  before: ScheduleGenerationV1,
  after: ScheduleGenerationV1,
  catalog: PlanningCatalog,
): GenerationPair {
  const beforeFacts = planningFacts(before, catalog);
  const afterFacts = planningFacts(after, catalog);
  const names = new Map(
    catalog.employees.map((employee) => [
      employee.id,
      `${employee.firstName} ${employee.lastName}`,
    ]),
  );
  return {
    before: { generation: before, facts: beforeFacts },
    after: { generation: after, facts: afterFacts },
    shifts: comparedShifts(beforeFacts, afterFacts),
    nameOf: (employeeId) => names.get(employeeId) ?? REMOVED_EMPLOYEE,
  };
}

/** La clé d'une case, construite depuis les champs du shift. */
function shiftKey(planned: PlannedShift): string {
  const shift = planned.shift;
  return `${shift.date}/${shift.shiftTemplateId}/${shift.positionId}`;
}

function comparedShifts(before: PlanningFacts, after: PlanningFacts): ComparedShift[] {
  const byKey = new Map<string, ComparedShift>();
  for (const planned of after.shifts) {
    const key = shiftKey(planned);
    byKey.set(key, { key, named: planned, before: undefined, after: planned });
  }
  for (const planned of before.shifts) {
    const key = shiftKey(planned);
    const existing = byKey.get(key);
    if (existing === undefined) {
      byKey.set(key, { key, named: planned, before: planned, after: undefined });
    } else {
      existing.before = planned;
    }
  }
  const kindOrder = kindOrderOf(before, after);
  return [...byKey.values()].sort((left, right) =>
    compareCells(left.named, right.named, kindOrder, after.positionOrder),
  );
}

/**
 * L'ordre des créneaux de la journée : celui d'après, par heure de début ; un créneau qui n'existe
 * plus vient ensuite.
 */
function kindOrderOf(before: PlanningFacts, after: PlanningFacts): Map<string, number> {
  const order = new Map<string, number>();
  for (const kind of [...after.shiftKinds, ...before.shiftKinds]) {
    if (!order.has(kind.shiftTemplateId)) order.set(kind.shiftTemplateId, order.size);
  }
  return order;
}

function compareCells(
  left: PlannedShift,
  right: PlannedShift,
  kindOrder: Map<string, number>,
  positionOrder: Map<string, number>,
): number {
  if (left.shift.date !== right.shift.date) return left.shift.date < right.shift.date ? -1 : 1;
  const leftKind = kindOrder.get(left.shift.shiftTemplateId) ?? 0;
  const rightKind = kindOrder.get(right.shift.shiftTemplateId) ?? 0;
  if (leftKind !== rightKind) return leftKind - rightKind;
  const leftPosition = positionOrder.get(left.shift.positionId) ?? 0;
  const rightPosition = positionOrder.get(right.shift.positionId) ?? 0;
  return leftPosition - rightPosition;
}
