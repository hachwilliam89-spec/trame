import type { ScheduleGenerationV1 } from '@trame/shared/contracts/scheduling';
import {
  durationLabel,
  localDateOf,
  localMinutesOfDay,
  localTimeLabel,
  previousDay,
  shortDayLabel,
} from '../calendar';
import type { ChangedInput } from './changed-inputs';
import type { GenerationPair, PairedGeneration } from './generation-pair';

type ProblemEmployee = ScheduleGenerationV1['problem']['employees'][number];
type Period = ProblemEmployee['unavailabilities'][number];
type Valuation = ScheduleGenerationV1['absenceValuations'][number];

/** Sous deux heures, « retranchée » reste au singulier : `1 h 30 retranchée`. */
const PLURAL_FROM_MINUTES = 120;

/** La marque et le titre d'une absence, selon ce que deviennent ses périodes. */
const ABSENCE_KINDS = {
  added: { nature: 'added', title: 'Absence ajoutée' },
  removed: { nature: 'removed', title: 'Absence retirée' },
  changed: { nature: 'changed', title: 'Absence modifiée' },
  revalued: { nature: 'changed', title: 'Absence revalorisée' },
} as const;

type AbsenceKind = keyof typeof ABSENCE_KINDS;

/** Une autre base que celle d'avant, quand les deux s'écrivent de la même façon. */
const ANOTHER_BASIS: Record<Valuation['method'], string> = {
  REFERENCE_PLANNING: 'd’après un autre planning de référence',
  EQUAL_SHARE_OF_ACTIVITY_DAYS: 'parts égales sur d’autres jours d’activité',
};

/**
 * Les absences ajoutées, retirées, modifiées ou revalorisées, une ligne par salarié présent des
 * deux côtés : ses périodes, et les minutes retranchées de son minimum avec leur base (US-033).
 */
export function absenceInputs(pair: GenerationPair): ChangedInput[] {
  const before = new Map(
    pair.before.generation.problem.employees.map((employee) => [employee.id, employee]),
  );
  const items: ChangedInput[] = [];
  for (const employee of pair.after.generation.problem.employees) {
    const previous = before.get(employee.id);
    if (previous === undefined) continue;
    const item = absenceInput(pair, previous, employee);
    if (item !== undefined) items.push(item);
  }
  return items;
}

function absenceInput(
  pair: GenerationPair,
  previous: ProblemEmployee,
  employee: ProblemEmployee,
): ChangedInput | undefined {
  const periodsBefore = previous.unavailabilities;
  const periodsAfter = employee.unavailabilities;
  const valuationBefore = valuationOf(pair.before, employee.id);
  const valuationAfter = valuationOf(pair.after, employee.id);
  const minutesBefore = valuationBefore?.absenceMinutes ?? 0;
  const minutesAfter = valuationAfter?.absenceMinutes ?? 0;
  const unchanged =
    samePeriods(periodsBefore, periodsAfter) &&
    minutesBefore === minutesAfter &&
    sameBasis(valuationBefore, valuationAfter);
  if (unchanged) return undefined;
  const kind = ABSENCE_KINDS[absenceKind(periodsBefore, periodsAfter)];
  const name = pair.nameOf(employee.id);
  const headline =
    kind.nature === 'added' ? addedAbsenceHeadline(pair.after, name, periodsAfter) : undefined;
  return {
    nature: kind.nature,
    title: kind.title,
    subject: absenceSubject(name, periodsBefore, periodsAfter, pair.after.facts.timeZone),
    change: valuedMinutesChange(minutesBefore, minutesAfter),
    detail: valuationDetail(pair, valuationBefore, valuationAfter),
    ...(headline === undefined ? {} : { headline }),
  };
}

function addedAbsenceHeadline(
  side: PairedGeneration,
  name: string,
  periods: readonly Period[],
): string | undefined {
  const [period] = periods;
  if (periods.length !== 1 || period === undefined) return undefined;
  const timeZone = side.facts.timeZone;
  const start = localDateOf(period.startsAt, timeZone);
  const end = localDateOf(period.endsAt, timeZone);
  if (start !== previousDay(end)) return undefined;
  if (
    localMinutesOfDay(period.startsAt, timeZone) !== 0 ||
    localMinutesOfDay(period.endsAt, timeZone) !== 0
  ) {
    return undefined;
  }
  const day = side.facts.days.find((candidate) => candidate.date === start);
  if (day === undefined) return undefined;
  return `${name} est absent ${day.name.toLocaleLowerCase('fr')}.`;
}

/** Mêmes périodes : seule la valorisation change. */
function absenceKind(before: readonly Period[], after: readonly Period[]): AbsenceKind {
  if (samePeriods(before, after)) return 'revalued';
  if (before.length === 0) return 'added';
  if (after.length === 0) return 'removed';
  return 'changed';
}

/**
 * `Yanis Morel, absent le lun. 7 (journée)` ; quand les périodes changent, celles d'avant puis
 * celles d'après : une absence prolongée garde son premier jour.
 */
function absenceSubject(
  name: string,
  before: readonly Period[],
  after: readonly Period[],
  timeZone: string,
): string {
  if (before.length === 0 && after.length === 0) return name;
  if (before.length === 0 || samePeriods(before, after)) {
    return `${name}, absent ${periodsLabel(after, timeZone)}`;
  }
  if (after.length === 0) return `${name}, plus absent ${periodsLabel(before, timeZone)}`;
  return `${name}, absent ${periodsLabel(before, timeZone)} → ${periodsLabel(after, timeZone)}`;
}

/** Deux instants égaux s'écrivent parfois avec des décalages différents : on compare l'instant. */
function samePeriods(before: readonly Period[], after: readonly Period[]): boolean {
  if (before.length !== after.length) return false;
  return before.every((period) =>
    after.some(
      (candidate) =>
        Date.parse(candidate.startsAt) === Date.parse(period.startsAt) &&
        Date.parse(candidate.endsAt) === Date.parse(period.endsAt),
    ),
  );
}

function periodsLabel(periods: readonly Period[], timeZone: string): string {
  return periods.map((period) => periodLabel(period, timeZone)).join(' et ');
}

/**
 * `le lun. 7 (journée)`, `du mar. 8 au jeu. 10`, `le mer. 9, 08 h–12 h`. La fin est exclue : une
 * absence qui finit à minuit s'arrête la veille, même un jour de changement d'heure.
 */
function periodLabel(period: Period, timeZone: string): string {
  const startDate = localDateOf(period.startsAt, timeZone);
  const endDate = localDateOf(period.endsAt, timeZone);
  const wholeDays =
    localMinutesOfDay(period.startsAt, timeZone) === 0 &&
    localMinutesOfDay(period.endsAt, timeZone) === 0;
  if (wholeDays) {
    const lastDay = previousDay(endDate);
    if (lastDay === startDate) return `le ${shortDayLabel(startDate)} (journée)`;
    return `du ${shortDayLabel(startDate)} au ${shortDayLabel(lastDay)}`;
  }
  const from = localTimeLabel(period.startsAt, timeZone);
  const until = localTimeLabel(period.endsAt, timeZone);
  if (startDate === endDate) return `le ${shortDayLabel(startDate)}, ${from}–${until}`;
  return `du ${shortDayLabel(startDate)}, ${from} au ${shortDayLabel(endDate)}, ${until}`;
}

function valuationOf(side: PairedGeneration, employeeId: string): Valuation | undefined {
  return side.generation.absenceValuations.find((valuation) => valuation.employeeId === employeeId);
}

/** `7 h retranchées de son minimum`, `7 h → 3 h 30 retranchées…`, ou plus rien. */
function valuedMinutesChange(before: number, after: number): string {
  if (after === 0) {
    const was = before > 0 ? `, ${durationLabel(before)} avant` : '';
    return `aucune heure retranchée de son minimum${was}`;
  }
  const removedWord = after < PLURAL_FROM_MINUTES ? 'retranchée' : 'retranchées';
  const values = before === 0 || before === after ? '' : `${durationLabel(before)} → `;
  return `${values}${durationLabel(after)} ${removedWord} de son minimum`;
}

/**
 * La même base de valorisation : la même méthode, sur le même planning de référence ou les
 * mêmes jours d'activité. Le minimum et la part par jour se lisent déjà dans le contrat et dans
 * les minutes retranchées.
 */
function sameBasis(before: Valuation | undefined, after: Valuation | undefined): boolean {
  if (before === undefined && after === undefined) return true;
  if (before === undefined || after === undefined) return false;
  if (before.method === 'REFERENCE_PLANNING') {
    return (
      after.method === 'REFERENCE_PLANNING' &&
      before.referenceGenerationId === after.referenceGenerationId
    );
  }
  return (
    after.method === 'EQUAL_SHARE_OF_ACTIVITY_DAYS' &&
    before.activityDays.length === after.activityDays.length &&
    before.activityDays.every((day) => after.activityDays.includes(day))
  );
}

/** La base d'après ; quand elle change, celle d'avant puis celle d'après. */
function valuationDetail(
  pair: GenerationPair,
  before: Valuation | undefined,
  after: Valuation | undefined,
): string {
  if (after === undefined) return '';
  const afterLabel = basisLabel(pair, after);
  if (before === undefined || sameBasis(before, after)) return afterLabel;
  const beforeLabel = basisLabel(pair, before);
  if (beforeLabel !== afterLabel) return `${beforeLabel} → ${afterLabel}`;
  return `${beforeLabel} → ${ANOTHER_BASIS[after.method]}`;
}

/** Un planning de référence se nomme par son heure quand il est l'une des deux générations. */
function basisLabel(pair: GenerationPair, valuation: Valuation): string {
  if (valuation.method === 'EQUAL_SHARE_OF_ACTIVITY_DAYS') {
    return 'parts égales sur ses jours d’activité';
  }
  const reference = [pair.before.generation, pair.after.generation].find(
    (generation) => generation.id === valuation.referenceGenerationId,
  );
  if (reference === undefined) return 'd’après un planning de référence';
  const finishedAt = reference.finishedAt ?? reference.createdAt;
  return `d’après le planning de ${localTimeLabel(finishedAt, pair.after.facts.timeZone)}`;
}
