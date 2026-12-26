import type { SchedulingProblemV1 } from '@trame/shared/contracts';
import { isSameScenario } from './same-scenario';

const FIRST_SKILL = '0190f0a0-0000-7000-8000-000000000031';
const SECOND_SKILL = '0190f0a0-0000-7000-8000-000000000032';

const problem: SchedulingProblemV1 = {
  weekStartsOn: '2026-11-23',
  timeZone: 'Europe/Paris',
  shifts: [],
  employees: [
    {
      id: '0190f0a0-0000-7000-8000-000000000041',
      qualifications: [
        { skillId: FIRST_SKILL, expiresOn: null },
        { skillId: SECOND_SKILL, expiresOn: '2026-12-30' },
      ],
      unavailabilities: [],
      contract: { weeklyMinutesMin: 1680, weeklyMinutesMax: 2100, absenceMinutes: 0 },
    },
  ],
  rules: [{ id: 'UN_SEUL_SHIFT' }],
  objective: { mode: 'STANDARD' },
};

function withEmployee(
  change: Partial<SchedulingProblemV1['employees'][number]>,
): SchedulingProblemV1 {
  return { ...problem, employees: problem.employees.map((one) => ({ ...one, ...change })) };
}

describe('Scénario inchangé depuis le calcul (US-073)', () => {
  it('ignore l’objectif du calcul : un calcul stable porte sur le même scénario', () => {
    const stable: SchedulingProblemV1 = {
      ...problem,
      objective: { mode: 'STABLE', referenceAssignments: [] },
    };

    expect(isSameScenario(problem, stable)).toBe(true);
  });

  it('ignore l’ordre de lecture en base, des listes comme des champs', () => {
    const reordered = withEmployee({
      qualifications: [
        { expiresOn: '2026-12-30', skillId: SECOND_SKILL },
        { expiresOn: null, skillId: FIRST_SKILL },
      ],
    });

    expect(isSameScenario(problem, reordered)).toBe(true);
  });

  it.each([
    [
      'une absence déclarée',
      withEmployee({
        unavailabilities: [
          { startsAt: '2026-11-24T00:00:00+01:00', endsAt: '2026-11-25T00:00:00+01:00' },
        ],
      }),
    ],
    ['une habilitation retirée', withEmployee({ qualifications: [] })],
    ['un salarié en moins', { ...problem, employees: [] }],
  ])('BDD Scénario modifié depuis le calcul : voit %s', (_case, changed) => {
    expect(isSameScenario(problem, changed)).toBe(false);
  });
});
