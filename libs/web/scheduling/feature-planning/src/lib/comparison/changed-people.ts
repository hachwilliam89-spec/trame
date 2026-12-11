import type { ScheduleGenerationV1 } from '@trame/shared/contracts/scheduling';
import { contractRange } from '../absence-view';
import {
  durationLabel,
  localDateOf,
  localMinutesOfDay,
  localTimeLabel,
  previousDay,
  shortDateLabel,
  shortDayLabel,
} from '../calendar';
import type { ChangedInput } from './changed-inputs';
import type { GenerationPair, PairedGeneration } from './generation-pair';

type ProblemEmployee = ScheduleGenerationV1['problem']['employees'][number];
type Period = ProblemEmployee['unavailabilities'][number];
type ExclusionReason = ScheduleGenerationV1['excludedEmployees'][number]['reason'];

const EXCLUSION_REASONS: Record<ExclusionReason, string> = {
  NO_CONTRACT_COVERING_WEEK: 'aucun contrat ne couvre la semaine',
  ABSENCE_VALUATION_TO_DEFINE: 'durée d’absence à définir',
};

const ABSENCE_TITLES = {
  added: 'Absence ajoutée',
  removed: 'Absence retirée',
  changed: 'Absence modifiée',
} as const;

/** Sous deux heures, « retranchée » reste au singulier : `1 h 30 retranchée`. */
const PLURAL_FROM_MINUTES = 120;

export function exclusionReasonLabel(reason: ExclusionReason): string {
  return EXCLUSION_REASONS[reason];
}

/**
 * Les absences ajoutées, retirées ou revalorisées, une ligne par salarié présent des deux côtés :
 * la période, et les minutes retranchées de son minimum avec leur méthode (US-033).
 */
export function absenceInputs(pair: GenerationPair): ChangedInput[] {
  const before = employeesOf(pair.before);
  const items: ChangedInput[] = [];
  for (const employee of pair.after.generation.problem.employees) {
    const previous = before.get(employee.id);
    if (previous === undefined) continue;
    const item = absenceInput(pair, previous, employee);
    if (item !== undefined) items.push(item);
  }
  return items;
}

/** Contrats, habilitations, puis salariés entrés, sortis ou écartés du calcul. */
export function peopleInputs(pair: GenerationPair): ChangedInput[] {
  return [...contractInputs(pair), ...qualificationInputs(pair), ...membershipInputs(pair)];
}

function absenceInput(
  pair: GenerationPair,
  previous: ProblemEmployee,
  employee: ProblemEmployee,
): ChangedInput | undefined {
  const added = employee.unavailabilities.filter((period) => !holds(previous, period));
  const removed = previous.unavailabilities.filter((period) => !holds(employee, period));
  const minutesBefore = valuedMinutes(pair.before, employee.id);
  const minutesAfter = valuedMinutes(pair.after, employee.id);
  if (added.length === 0 && removed.length === 0 && minutesBefore === minutesAfter)
    return undefined;
  const nature = absenceNature(added, removed);
  const zone = pair.after.facts.timeZone;
  const subject = [pair.nameOf(employee.id)];
  if (added.length > 0) subject.push(`absent ${periodsLabel(added, zone)}`);
  if (removed.length > 0) subject.push(`plus absent ${periodsLabel(removed, zone)}`);
  return {
    nature,
    title: ABSENCE_TITLES[nature],
    subject: subject.join(', '),
    change: valuedMinutesChange(minutesBefore, minutesAfter),
    detail: valuationDetail(pair, employee.id),
  };
}

function absenceNature(
  added: readonly Period[],
  removed: readonly Period[],
): ChangedInput['nature'] {
  if (removed.length === 0 && added.length > 0) return 'added';
  if (added.length === 0 && removed.length > 0) return 'removed';
  return 'changed';
}

/** Deux instants égaux s'écrivent parfois avec des décalages différents : on compare l'instant. */
function holds(employee: ProblemEmployee, period: Period): boolean {
  return employee.unavailabilities.some(
    (candidate) =>
      Date.parse(candidate.startsAt) === Date.parse(period.startsAt) &&
      Date.parse(candidate.endsAt) === Date.parse(period.endsAt),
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

function valuedMinutes(side: PairedGeneration, employeeId: string): number {
  const valuation = side.generation.absenceValuations.find(
    (candidate) => candidate.employeeId === employeeId,
  );
  return valuation?.absenceMinutes ?? 0;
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

/** La méthode de la valorisation d'après : le planning de référence, ou les parts égales. */
function valuationDetail(pair: GenerationPair, employeeId: string): string {
  const valuation = pair.after.generation.absenceValuations.find(
    (candidate) => candidate.employeeId === employeeId,
  );
  if (valuation === undefined) return '';
  if (valuation.method === 'EQUAL_SHARE_OF_ACTIVITY_DAYS') {
    return 'parts égales sur ses jours d’activité';
  }
  const reference = pair.before.generation;
  if (valuation.referenceGenerationId !== reference.id) return 'd’après un planning de référence';
  const finishedAt = reference.finishedAt ?? reference.createdAt;
  return `d’après le planning de ${localTimeLabel(finishedAt, pair.after.facts.timeZone)}`;
}

function contractInputs(pair: GenerationPair): ChangedInput[] {
  const before = employeesOf(pair.before);
  const items: ChangedInput[] = [];
  for (const employee of pair.after.generation.problem.employees) {
    const previous = before.get(employee.id)?.contract;
    const current = employee.contract;
    if (previous === undefined) continue;
    const sameBounds =
      previous.weeklyMinutesMin === current.weeklyMinutesMin &&
      previous.weeklyMinutesMax === current.weeklyMinutesMax;
    if (sameBounds) continue;
    const was = contractRange(previous.weeklyMinutesMin, previous.weeklyMinutesMax);
    const is = contractRange(current.weeklyMinutesMin, current.weeklyMinutesMax);
    items.push({
      nature: 'changed',
      title: 'Contrat modifié',
      subject: `Contrat de ${pair.nameOf(employee.id)}`,
      change: `${was} → ${is}`,
      detail: '',
    });
  }
  return items;
}

/** Une habilitation ajoutée, retirée, ou dont l'échéance change. */
function qualificationInputs(pair: GenerationPair): ChangedInput[] {
  const before = employeesOf(pair.before);
  const items: ChangedInput[] = [];
  for (const employee of pair.after.generation.problem.employees) {
    const previous = before.get(employee.id);
    if (previous === undefined) continue;
    const skillIds = new Set(
      [...employee.qualifications, ...previous.qualifications].map((held) => held.skillId),
    );
    for (const skillId of skillIds) {
      const was = previous.qualifications.find((held) => held.skillId === skillId);
      const is = employee.qualifications.find((held) => held.skillId === skillId);
      if (sameExpiry(was, is)) continue;
      const subject = `${pair.nameOf(employee.id)}, ${pair.after.facts.skillNameOf(skillId)}`;
      items.push(qualificationInput(subject, was?.expiresOn, is?.expiresOn));
    }
  }
  return items;
}

function sameExpiry(
  was: { expiresOn: string | null } | undefined,
  is: { expiresOn: string | null } | undefined,
): boolean {
  if (was === undefined || is === undefined) return false;
  return was.expiresOn === is.expiresOn;
}

/** `undefined` : l'habilitation n'est pas détenue de ce côté ; `null` : sans échéance. */
function qualificationInput(
  subject: string,
  before: string | null | undefined,
  after: string | null | undefined,
): ChangedInput {
  if (before === undefined) {
    return {
      nature: 'added',
      title: 'Habilitation ajoutée',
      subject,
      change: expiryLabel(after),
      detail: '',
    };
  }
  if (after === undefined) {
    return {
      nature: 'removed',
      title: 'Habilitation retirée',
      subject,
      change: 'plus détenue',
      detail: '',
    };
  }
  const change = `${expiryLabel(before)} → ${expiryLabel(after)}`;
  return { nature: 'changed', title: 'Habilitation modifiée', subject, change, detail: '' };
}

function expiryLabel(expiresOn: string | null | undefined): string {
  if (expiresOn === null || expiresOn === undefined) return 'sans échéance';
  return `jusqu’au ${shortDateLabel(expiresOn)}`;
}

/** Un salarié entré dans le calcul, ou qui en sort : écarté avec son motif, ou parti. */
function membershipInputs(pair: GenerationPair): ChangedInput[] {
  const before = employeesOf(pair.before);
  const after = employeesOf(pair.after);
  const items: ChangedInput[] = [];
  for (const employeeId of after.keys()) {
    if (before.has(employeeId)) continue;
    const wasExcluded = exclusionOf(pair.before, employeeId) !== undefined;
    const change = wasExcluded ? 'de nouveau dans le calcul' : 'entré dans le calcul';
    const title = wasExcluded ? 'Salarié de retour' : 'Salarié entré';
    items.push({ nature: 'added', title, subject: pair.nameOf(employeeId), change, detail: '' });
  }
  for (const employeeId of before.keys()) {
    if (after.has(employeeId)) continue;
    const reason = exclusionOf(pair.after, employeeId);
    const subject = pair.nameOf(employeeId);
    if (reason === undefined) {
      items.push({
        nature: 'removed',
        title: 'Salarié sorti',
        subject,
        change: 'sorti du calcul',
        detail: '',
      });
      continue;
    }
    const change = `hors du calcul, ${exclusionReasonLabel(reason)}`;
    items.push({ nature: 'removed', title: 'Salarié écarté', subject, change, detail: '' });
  }
  return items;
}

function exclusionOf(side: PairedGeneration, employeeId: string): ExclusionReason | undefined {
  return side.generation.excludedEmployees.find((excluded) => excluded.employeeId === employeeId)
    ?.reason;
}

function employeesOf(side: PairedGeneration): Map<string, ProblemEmployee> {
  return new Map(side.generation.problem.employees.map((employee) => [employee.id, employee]));
}
