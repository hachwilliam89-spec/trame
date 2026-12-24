import type { SchedulingProblemV1, SchedulingRuleV1 } from '@trame/shared/contracts/scheduling';
import type { ScenarioValues } from './saved-values';

/** Un besoin de la semaine : un jour, un créneau type, un poste. */
export interface NeedCell {
  date: string;
  shiftTemplateId: string;
  positionId: string;
}

/** Une donnée enregistrée qui diffère de l'instantané du planning affiché. */
export type ScenarioModification =
  | { kind: 'need'; key: string; cell: NeedCell; before: number; after: number }
  | { kind: 'rule'; key: string; before: number; after: number };

export function needKey(cell: NeedCell): string {
  return [cell.date, cell.shiftTemplateId, cell.positionId].join('/');
}

export function needCell(key: string): NeedCell {
  const [date = '', shiftTemplateId = '', positionId = ''] = key.split('/');
  return { date, shiftTemplateId, positionId };
}

/**
 * Ce que le prochain calcul lira de différent. C'est une comparaison de valeurs : elle ne dit rien
 * de l'effet sur le planning, que seul le moteur connaît.
 */
export function scenarioModifications(
  problem: SchedulingProblemV1,
  needs: ScenarioValues,
  rules: ScenarioValues,
): ScenarioModification[] {
  return [
    ...needModifications(calculatedNeeds(problem), needs),
    ...ruleModifications(calculatedRules(problem), rules),
  ];
}

/** Le nombre de personnes requis par case dans l'instantané du calcul. */
export function calculatedNeeds(problem: SchedulingProblemV1): ScenarioValues {
  return new Map(problem.shifts.map((shift) => [needKey(shift), shift.requiredCount]));
}

/** La valeur, en minutes, de chaque règle réglable dans l'instantané du calcul. */
export function calculatedRules(problem: SchedulingProblemV1): ScenarioValues {
  const values = new Map<string, number>();
  for (const rule of problem.rules) {
    const minutes = minutesOf(rule);
    if (minutes !== undefined) values.set(rule.id, minutes);
  }
  return values;
}

/** Une case absente d'un côté y vaut 0 : un besoin à 0 n'est ni enregistré ni envoyé au moteur. */
function needModifications(
  calculated: ScenarioValues,
  current: ScenarioValues,
): ScenarioModification[] {
  const modifications: ScenarioModification[] = [];
  for (const key of new Set([...calculated.keys(), ...current.keys()])) {
    const before = calculated.get(key) ?? 0;
    const after = current.get(key) ?? 0;
    if (before !== after) {
      modifications.push({ kind: 'need', key, cell: needCell(key), before, after });
    }
  }
  return modifications;
}

function ruleModifications(
  calculated: ScenarioValues,
  current: ScenarioValues,
): ScenarioModification[] {
  const modifications: ScenarioModification[] = [];
  for (const [key, after] of current) {
    const before = calculated.get(key);
    if (before !== undefined && before !== after) {
      modifications.push({ kind: 'rule', key, before, after });
    }
  }
  return modifications;
}

function minutesOf(rule: SchedulingRuleV1): number | undefined {
  if (rule.id === 'REPOS_QUOTIDIEN_MIN') return rule.minimumMinutes;
  if (rule.id === 'DUREE_QUOTIDIENNE_MAX' || rule.id === 'DUREE_HEBDOMADAIRE_MAX') {
    return rule.maximumMinutes;
  }
  return undefined;
}
