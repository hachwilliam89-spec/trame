import type { SchedulingProblemV1 } from '@trame/shared/contracts';

/**
 * Vrai si les données de la semaine (besoins, créneaux, salariés, absences, règles) sont celles du
 * calcul. L'objectif est ignoré : il décrit la recherche, pas le scénario.
 */
export function isSameScenario(
  calculated: SchedulingProblemV1,
  current: SchedulingProblemV1,
): boolean {
  return canonicalScenario(calculated) === canonicalScenario(current);
}

function canonicalScenario(problem: SchedulingProblemV1): string {
  const { objective: _ignoredObjective, ...scenario } = problem;
  return canonicalJson(scenario);
}

/** Les listes du problème sont des ensembles : l'ordre de lecture en base ne doit rien changer. */
function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).sort().join(',')}]`;
  }
  if (typeof value === 'object' && value !== null) {
    const fields = Object.entries(value).map(
      ([name, field]) => `${JSON.stringify(name)}:${canonicalJson(field)}`,
    );
    return `{${fields.sort().join(',')}}`;
  }
  return JSON.stringify(value);
}
