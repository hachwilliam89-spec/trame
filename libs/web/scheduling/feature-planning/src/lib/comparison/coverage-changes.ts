import type { PlannedShift } from '../planning-facts';
import type { ComparedShift, GenerationPair } from './generation-pair';

/** Un poste dans une case : personnes affectées et places requises ; 0 et 0 sans besoin. */
export interface CoverageCount {
  assigned: number;
  required: number;
}

/** Un poste d'une case de la semaine, avant et après le calcul. */
export interface PositionCoverage {
  key: string;
  date: string;
  shiftTemplateId: string;
  positionId: string;
  /** `Lundi matin`. */
  slotLabel: string;
  positionName: string;
  before: CoverageCount;
  after: CoverageCount;
  /** `Cariste · lundi matin : 2 sur 2 → 1 sur 2`. */
  label: string;
}

/** Un poste encore en manque après le calcul. */
export interface RemainingShortfall {
  key: string;
  date: string;
  shiftTemplateId: string;
  /** `Samedi matin`. */
  slotLabel: string;
  positionName: string;
  assigned: number;
  required: number;
  /** Places non pourvues après le calcul. */
  missing: number;
  /** Celles qui manquaient déjà sur ce poste : jamais plus que le manque d'avant. */
  alreadyMissing: number;
  newlyMissing: number;
}

/** Les manques d'un créneau, en une ligne courte. */
export interface SlotShortfall {
  date: string;
  shiftTemplateId: string;
  /** `Lundi matin`. */
  slotLabel: string;
  /** `nouveau manque`, `2 manques déjà présents` ; `undefined` quand le créneau cumule les deux. */
  summary: string | undefined;
  /**
   * Quand le créneau cumule un manque ancien et un nouveau, une ligne par poste, lisible sans la
   * couleur : `Cariste : 1 place manquait déjà`, puis les nouvelles places non pourvues.
   */
  positionLines: string[];
}

export interface CoverageSlot {
  shiftTemplateId: string;
  label: string;
  before: CoverageCount;
  after: CoverageCount;
  /** Les postes modifiés ou encore en manque, avec leurs deux chiffres. */
  positions: PositionCoverage[];
  hasChange: boolean;
}

export interface CoverageDay {
  date: string;
  label: string;
  slots: CoverageSlot[];
}

interface SlotGroup {
  date: string;
  shiftTemplateId: string;
  slotLabel: string;
  positions: RemainingShortfall[];
}

/** La couverture d'un poste dans une case, avant → après. */
export function positionCoverage(compared: ComparedShift): PositionCoverage {
  const named = compared.named;
  const before = countOf(compared.before);
  const after = countOf(compared.after);
  const slotLabel = `${named.day.name} ${named.kind.label.toLocaleLowerCase('fr')}`;
  return {
    key: compared.key,
    date: named.shift.date,
    shiftTemplateId: named.shift.shiftTemplateId,
    positionId: named.shift.positionId,
    slotLabel,
    positionName: named.positionName,
    before,
    after,
    label: `${named.positionName} · ${slotLabel.toLocaleLowerCase('fr')} : ${countsLabel(before, after)}`,
  };
}

/** Les postes dont les personnes affectées ou les places requises changent. */
export function changedPositions(pair: GenerationPair): PositionCoverage[] {
  return pair.shifts
    .map(positionCoverage)
    .filter((position) => !sameCount(position.before, position.after));
}

/** Les postes en manque après le calcul, chacun dit nouveau ou déjà présent. */
export function remainingShortfalls(pair: GenerationPair): RemainingShortfall[] {
  const shortfalls: RemainingShortfall[] = [];
  for (const position of pair.shifts.map(positionCoverage)) {
    const missing = missingOf(position.after);
    if (missing === 0) continue;
    // Un manque qui grandit garde sa part d'avant ; celle qui s'ajoute est nouvelle.
    const alreadyMissing = Math.min(missingOf(position.before), missing);
    shortfalls.push({
      key: position.key,
      date: position.date,
      shiftTemplateId: position.shiftTemplateId,
      slotLabel: position.slotLabel,
      positionName: position.positionName,
      assigned: position.after.assigned,
      required: position.after.required,
      missing,
      alreadyMissing,
      newlyMissing: missing - alreadyMissing,
    });
  }
  return shortfalls;
}

/** Une ligne par créneau en manque : `Lundi matin : nouveau manque`. */
export function slotShortfalls(shortfalls: readonly RemainingShortfall[]): SlotShortfall[] {
  const groups = new Map<string, SlotGroup>();
  for (const shortfall of shortfalls) {
    const key = `${shortfall.date}/${shortfall.shiftTemplateId}`;
    const group = groups.get(key) ?? {
      date: shortfall.date,
      shiftTemplateId: shortfall.shiftTemplateId,
      slotLabel: shortfall.slotLabel,
      positions: [],
    };
    group.positions.push(shortfall);
    groups.set(key, group);
  }
  return [...groups.values()].map(describeSlot);
}

/** Les cases de la semaine dans l’ordre du site, avec un total par jour et créneau. */
export function coverageWeek(pair: GenerationPair): CoverageDay[] {
  const slotsByDate = new Map<string, Map<string, CoverageSlot>>();
  for (const shift of pair.shifts) {
    const position = positionCoverage(shift);
    const slots = slotsByDate.get(position.date) ?? new Map<string, CoverageSlot>();
    const slot = slots.get(position.shiftTemplateId) ?? {
      shiftTemplateId: position.shiftTemplateId,
      label: shift.named.kind.label,
      before: { assigned: 0, required: 0 },
      after: { assigned: 0, required: 0 },
      positions: [],
      hasChange: false,
    };
    addCoverage(slot.before, position.before);
    addCoverage(slot.after, position.after);
    const changed = !sameCount(position.before, position.after);
    slot.hasChange ||= changed;
    if (changed || missingOf(position.after) > 0) slot.positions.push(position);
    slots.set(position.shiftTemplateId, slot);
    slotsByDate.set(position.date, slots);
  }
  return pair.after.facts.days.map((day) => ({
    date: day.date,
    label: `${day.name} ${day.dayOfMonth}`,
    slots: [...(slotsByDate.get(day.date)?.values() ?? [])],
  }));
}

function addCoverage(total: CoverageCount, position: CoverageCount): void {
  total.assigned += Math.min(position.assigned, position.required);
  total.required += position.required;
}

function countOf(planned: PlannedShift | undefined): CoverageCount {
  if (planned === undefined) return { assigned: 0, required: 0 };
  return { assigned: planned.employeeIds.length, required: planned.shift.requiredCount };
}

function sameCount(left: CoverageCount, right: CoverageCount): boolean {
  return left.assigned === right.assigned && left.required === right.required;
}

function countsLabel(before: CoverageCount, after: CoverageCount): string {
  const afterLabel = `${after.assigned} sur ${after.required}`;
  if (sameCount(before, after)) return `${afterLabel}, inchangé`;
  return `${before.assigned} sur ${before.required} → ${afterLabel}`;
}

/** Une affectation au-delà du besoin ne comble pas le manque d'un autre poste. */
function missingOf(count: CoverageCount): number {
  return Math.max(count.required - count.assigned, 0);
}

function describeSlot(group: SlotGroup): SlotShortfall {
  const alreadyMissing = total(group.positions, (position) => position.alreadyMissing);
  const newlyMissing = total(group.positions, (position) => position.newlyMissing);
  const slot = {
    date: group.date,
    shiftTemplateId: group.shiftTemplateId,
    slotLabel: group.slotLabel,
  };
  if (alreadyMissing > 0 && newlyMissing > 0) {
    return { ...slot, summary: undefined, positionLines: positionLines(group.positions) };
  }
  const summary = newlyMissing > 0 ? newShortfalls(newlyMissing) : knownShortfalls(alreadyMissing);
  return { ...slot, summary, positionLines: [] };
}

function positionLines(positions: readonly RemainingShortfall[]): string[] {
  const lines: string[] = [];
  for (const position of positions) {
    if (position.alreadyMissing > 0) {
      lines.push(`${position.positionName} : ${placesAlreadyMissing(position.alreadyMissing)}`);
    }
  }
  for (const position of positions) {
    if (position.newlyMissing > 0) {
      lines.push(`${position.positionName} : ${placesNewlyMissing(position.newlyMissing)}`);
    }
  }
  return lines;
}

function total(
  positions: readonly RemainingShortfall[],
  count: (position: RemainingShortfall) => number,
): number {
  let sum = 0;
  for (const position of positions) sum += count(position);
  return sum;
}

function newShortfalls(count: number): string {
  return count === 1 ? 'nouveau manque' : `${count} nouveaux manques`;
}

function knownShortfalls(count: number): string {
  return count === 1 ? 'manque déjà présent' : `${count} manques déjà présents`;
}

function placesAlreadyMissing(count: number): string {
  return count === 1 ? '1 place manquait déjà' : `${count} places manquaient déjà`;
}

function placesNewlyMissing(count: number): string {
  return count === 1 ? '1 nouvelle place non pourvue' : `${count} nouvelles places non pourvues`;
}
