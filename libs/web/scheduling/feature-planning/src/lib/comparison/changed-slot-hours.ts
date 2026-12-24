import type { ScheduleGenerationV1 } from '@trame/shared/contracts/scheduling';
import { durationLabel, localTimeLabel } from '../calendar';
import type { PlannedShift } from '../planning-facts';
import type { ChangedInput } from './changed-inputs';
import type { ComparedShift, GenerationPair } from './generation-pair';

type Pause = NonNullable<ScheduleGenerationV1['problem']['shifts'][number]['breaks']>[number];

const MINUTE_IN_MILLISECONDS = 60_000;

/**
 * Les horaires d'un créneau type, comparés jour par jour : le créneau type les fixe pour tous
 * ses postes et tous ses jours, une ligne suffit. Comparer le même jour évite de confondre un
 * changement d'heure avec une modification ; le poste des cases n'y change rien. Les horaires
 * comprennent la pause et le temps effectif.
 */
export function slotHoursInputs(pair: GenerationPair): ChangedInput[] {
  const timeZone = pair.after.facts.timeZone;
  const before = new Map<string, PlannedShift>();
  const after = new Map<string, PlannedShift>();
  for (const compared of pair.shifts) {
    addSlotDay(before, compared.before);
    addSlotDay(after, compared.after);
  }
  const items: ChangedInput[] = [];
  const reported = new Set<string>();
  for (const [slotDay, current] of after) {
    const previous = before.get(slotDay);
    const templateId = current.shift.shiftTemplateId;
    if (previous === undefined || reported.has(templateId)) continue;
    const item = slotHoursInput(previous, current, timeZone);
    if (item === undefined) continue;
    reported.add(templateId);
    items.push(item);
  }
  return items;
}

/** Une case par jour et créneau type suffit : ses postes en partagent les horaires. */
function addSlotDay(slotDays: Map<string, PlannedShift>, planned: PlannedShift | undefined): void {
  if (planned === undefined) return;
  const slotDay = `${planned.shift.date}/${planned.shift.shiftTemplateId}`;
  if (!slotDays.has(slotDay)) slotDays.set(slotDay, planned);
}

/**
 * Le premier changement fait la ligne : les heures, puis la pause, puis le temps effectif. Les
 * suivants la précisent, après la pause quand elle ne change pas.
 */
function slotHoursInput(
  before: PlannedShift,
  after: PlannedShift,
  timeZone: string,
): ChangedInput | undefined {
  const changes = slotChanges(before, after, timeZone);
  const firstChange = changes[0];
  if (firstChange === undefined) return undefined;
  const details = [pauseNote(before.shift.breaks, after.shift.breaks), ...changes.slice(1)];
  return {
    nature: 'changed',
    title: 'Horaires modifiés',
    subject: after.kind.label,
    change: firstChange,
    detail: details.filter((detail) => detail !== '').join(', '),
  };
}

function slotChanges(before: PlannedShift, after: PlannedShift, timeZone: string): string[] {
  const changes: string[] = [];
  if (before.hours !== after.hours) changes.push(`${before.hours} → ${after.hours}`);
  const pause = pauseChange(before.shift.breaks, after.shift.breaks, timeZone);
  if (pause !== undefined) changes.push(pause);
  const effectiveBefore = before.shift.effectiveMinutes;
  const effectiveAfter = after.shift.effectiveMinutes;
  if (effectiveBefore !== effectiveAfter) {
    changes.push(`${durationLabel(effectiveBefore)} → ${durationLabel(effectiveAfter)} effectives`);
  }
  return changes;
}

/** Une pause connue des deux côtés qui change : `pause 09 h–09 h 20 → pause 10 h–10 h 20`. */
function pauseChange(
  before: readonly Pause[] | undefined,
  after: readonly Pause[] | undefined,
  timeZone: string,
): string | undefined {
  if (before === undefined || after === undefined || !pausesChanged(before, after))
    return undefined;
  return `${pausesLabel(before, timeZone)} → ${pausesLabel(after, timeZone)}`;
}

/**
 * La pause qui ne change pas, ou qui ne peut se comparer. Une génération plus ancienne n'a pas
 * gardé ses pauses : une pause inconnue n'est pas une absence de pause, rien n'en est déduit.
 */
function pauseNote(
  before: readonly Pause[] | undefined,
  after: readonly Pause[] | undefined,
): string {
  if (before === undefined && after === undefined) return '';
  if (before === undefined) return 'pause non enregistrée dans le calcul d’avant';
  if (after === undefined) return 'pause non enregistrée dans le calcul d’après';
  if (!samePauses(before, after)) return '';
  const minutes = pauseMinutes(after);
  if (minutes === 0) return '';
  return `pause de ${minutesLabel(minutes)}`;
}

export function pausesChanged(
  before: readonly Pause[] | undefined,
  after: readonly Pause[] | undefined,
): boolean {
  return before !== undefined && after !== undefined && !samePauses(before, after);
}

/** Deux instants égaux s'écrivent parfois avec des décalages différents : on compare l'instant. */
function samePauses(before: readonly Pause[], after: readonly Pause[]): boolean {
  if (before.length !== after.length) return false;
  const sortedAfter = sortedPauses(after);
  return sortedPauses(before).every((pause, index) => {
    const other = sortedAfter[index];
    return (
      other !== undefined &&
      Date.parse(pause.startsAt) === Date.parse(other.startsAt) &&
      Date.parse(pause.endsAt) === Date.parse(other.endsAt)
    );
  });
}

/** `sans pause`, `pause 09 h–09 h 20`, `pauses 09 h–09 h 20 et 12 h–12 h 10`. */
function pausesLabel(pauses: readonly Pause[], timeZone: string): string {
  if (pauses.length === 0) return 'sans pause';
  const intervals = sortedPauses(pauses).map(
    (pause) =>
      `${localTimeLabel(pause.startsAt, timeZone)}–${localTimeLabel(pause.endsAt, timeZone)}`,
  );
  const word = intervals.length === 1 ? 'pause' : 'pauses';
  return `${word} ${intervals.join(' et ')}`;
}

function sortedPauses(pauses: readonly Pause[]): Pause[] {
  return [...pauses].sort((left, right) => Date.parse(left.startsAt) - Date.parse(right.startsAt));
}

function pauseMinutes(pauses: readonly Pause[]): number {
  let total = 0;
  for (const pause of pauses) {
    total += (Date.parse(pause.endsAt) - Date.parse(pause.startsAt)) / MINUTE_IN_MILLISECONDS;
  }
  return total;
}

function minutesLabel(minutes: number): string {
  return minutes < 60 ? `${minutes} min` : durationLabel(minutes);
}

export function assignmentHoursChanged({ before, after }: ComparedShift): boolean {
  if (!before || !after) return false;
  return (
    before.hours !== after.hours ||
    before.shift.effectiveMinutes !== after.shift.effectiveMinutes ||
    pausesChanged(before.shift.breaks, after.shift.breaks)
  );
}
