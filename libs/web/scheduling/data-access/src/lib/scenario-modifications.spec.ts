import type { SchedulingProblemV1 } from '@trame/shared/contracts/scheduling';
import { needKey, scenarioModifications } from './scenario-modifications';

const MORNING = '0190f0a0-0000-7000-8000-000000000011';
const FORKLIFT = '0190f0a0-0000-7000-8000-000000000021';
const PICKING = '0190f0a0-0000-7000-8000-000000000022';
const saturdayForklift = {
  date: '2026-12-12',
  shiftTemplateId: MORNING,
  positionId: FORKLIFT,
};
const saturdayPicking = { ...saturdayForklift, positionId: PICKING };

/** L'instantané du planning affiché, réduit aux besoins et aux règles que la liste compare. */
const problem = {
  shifts: [
    { id: 'A/0', ...saturdayForklift, requiredCount: 3 },
    { id: 'A/1', ...saturdayPicking, requiredCount: 2 },
  ],
  rules: [
    { id: 'UN_SEUL_SHIFT' },
    { id: 'REPOS_QUOTIDIEN_MIN', minimumMinutes: 660 },
    { id: 'DUREE_HEBDOMADAIRE_MAX', maximumMinutes: 2880 },
  ],
} as unknown as SchedulingProblemV1;

function needs(forklift: number, picking: number) {
  return new Map([
    [needKey(saturdayForklift), forklift],
    [needKey(saturdayPicking), picking],
  ]);
}
const legalRules = new Map([
  ['REPOS_QUOTIDIEN_MIN', 660],
  ['DUREE_HEBDOMADAIRE_MAX', 2880],
]);

describe('Modifications depuis le planning affiché (US-094)', () => {
  it('ne trouve rien quand les données sont celles du calcul', () => {
    expect(scenarioModifications(problem, needs(3, 2), legalRules)).toEqual([]);
  });

  it('BDD : un besoin réduit de 3 à 2 est une modification', () => {
    expect(scenarioModifications(problem, needs(2, 2), legalRules)).toEqual([
      {
        kind: 'need',
        key: needKey(saturdayForklift),
        cell: saturdayForklift,
        before: 3,
        after: 2,
      },
    ]);
  });

  it('compte un besoin supprimé, absent des données, et un besoin ajouté, absent du calcul', () => {
    const monday = { ...saturdayForklift, date: '2026-12-07' };
    const current = new Map([
      [needKey(saturdayForklift), 3],
      [needKey(monday), 1],
    ]);

    const found = scenarioModifications(problem, current, legalRules);

    expect(found.map(({ key, before, after }) => ({ key, before, after }))).toEqual([
      { key: needKey(saturdayPicking), before: 2, after: 0 },
      { key: needKey(monday), before: 0, after: 1 },
    ]);
  });

  it('BDD : une règle durcie de 48 h à 30 h est une modification', () => {
    const rules = new Map([...legalRules, ['DUREE_HEBDOMADAIRE_MAX', 1800] as const]);

    expect(scenarioModifications(problem, needs(3, 2), rules)).toEqual([
      { kind: 'rule', key: 'DUREE_HEBDOMADAIRE_MAX', before: 2880, after: 1800 },
    ]);
  });
});
