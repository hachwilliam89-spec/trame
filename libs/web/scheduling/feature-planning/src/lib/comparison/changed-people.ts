import type { ScheduleGenerationV1 } from '@trame/shared/contracts/scheduling';
import { contractRange } from '../absence-view';
import { shortDateLabel } from '../calendar';
import type { ChangedInput } from './changed-inputs';
import type { GenerationPair, PairedGeneration } from './generation-pair';

type ProblemEmployee = ScheduleGenerationV1['problem']['employees'][number];
type ExclusionReason = ScheduleGenerationV1['excludedEmployees'][number]['reason'];

/**
 * La place d'un salarié dans une génération : dans le calcul, écarté avec son motif, ou absent
 * des salariés du site cette semaine-là.
 */
type Membership =
  { state: 'calculated' } | { state: 'excluded'; reason: ExclusionReason } | { state: 'away' };

const EXCLUSION_REASONS: Record<ExclusionReason, string> = {
  NO_CONTRACT_COVERING_WEEK: 'aucun contrat ne couvre la semaine',
  ABSENCE_VALUATION_TO_DEFINE: 'durée d’absence à définir',
};

export function exclusionReasonLabel(reason: ExclusionReason): string {
  return EXCLUSION_REASONS[reason];
}

/** Contrats, habilitations, puis salariés entrés, sortis ou écartés du calcul. */
export function peopleInputs(pair: GenerationPair): ChangedInput[] {
  return [...contractInputs(pair), ...qualificationInputs(pair), ...membershipInputs(pair)];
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

/**
 * Un salarié qui entre dans le calcul, en sort, ou y reste écarté pour un autre motif. Un salarié
 * écarté n'est pas dans le problème : on lit aussi les écartés, des deux côtés.
 */
function membershipInputs(pair: GenerationPair): ChangedInput[] {
  const items: ChangedInput[] = [];
  for (const employeeId of employeeIdsOf(pair)) {
    const was = membershipOf(pair.before, employeeId);
    const is = membershipOf(pair.after, employeeId);
    const item = membershipInput(pair.nameOf(employeeId), was, is);
    if (item !== undefined) items.push(item);
  }
  return items;
}

/** Les salariés calculés, puis les écartés, d'après puis d'avant, chacun une fois. */
function employeeIdsOf(pair: GenerationPair): Set<string> {
  const sides = [pair.after.generation, pair.before.generation];
  const ids = new Set<string>();
  for (const generation of sides) {
    for (const employee of generation.problem.employees) ids.add(employee.id);
  }
  for (const generation of sides) {
    for (const excluded of generation.excludedEmployees) ids.add(excluded.employeeId);
  }
  return ids;
}

function membershipOf(side: PairedGeneration, employeeId: string): Membership {
  const generation = side.generation;
  if (generation.problem.employees.some((employee) => employee.id === employeeId)) {
    return { state: 'calculated' };
  }
  const excluded = generation.excludedEmployees.find(
    (candidate) => candidate.employeeId === employeeId,
  );
  if (excluded !== undefined) return { state: 'excluded', reason: excluded.reason };
  return { state: 'away' };
}

function membershipInput(name: string, was: Membership, is: Membership): ChangedInput | undefined {
  if (is.state === 'calculated') return enteredInput(name, was);
  if (is.state === 'excluded') return excludedInput(name, was, is.reason);
  return leftInput(name, was);
}

/** Dans le calcul d'après : entré, ou de retour après un écart. */
function enteredInput(name: string, was: Membership): ChangedInput | undefined {
  if (was.state === 'calculated') return undefined;
  if (was.state === 'excluded') {
    const change = 'de nouveau dans le calcul';
    return { nature: 'added', title: 'Salarié de retour', subject: name, change, detail: '' };
  }
  const change = 'entré dans le calcul';
  return { nature: 'added', title: 'Salarié entré', subject: name, change, detail: '' };
}

/** Écarté du calcul d'après : il en sort, il arrive sur le site déjà écarté, ou son motif change. */
function excludedInput(
  name: string,
  was: Membership,
  reason: ExclusionReason,
): ChangedInput | undefined {
  const reasonLabel = exclusionReasonLabel(reason);
  if (was.state === 'excluded') {
    if (was.reason === reason) return undefined;
    const change = `${exclusionReasonLabel(was.reason)} → ${reasonLabel}`;
    return {
      nature: 'changed',
      title: 'Salarié toujours écarté',
      subject: name,
      change,
      detail: '',
    };
  }
  const nature = was.state === 'calculated' ? 'removed' : 'added';
  const change = `hors du calcul, ${reasonLabel}`;
  return { nature, title: 'Salarié écarté', subject: name, change, detail: '' };
}

/** Plus parmi les salariés du site : sorti du calcul, ou déjà écarté avant. */
function leftInput(name: string, was: Membership): ChangedInput | undefined {
  if (was.state === 'away') return undefined;
  const change = was.state === 'calculated' ? 'sorti du calcul' : 'ne fait plus partie du site';
  return { nature: 'removed', title: 'Salarié sorti', subject: name, change, detail: '' };
}

function employeesOf(side: PairedGeneration): Map<string, ProblemEmployee> {
  return new Map(side.generation.problem.employees.map((employee) => [employee.id, employee]));
}
