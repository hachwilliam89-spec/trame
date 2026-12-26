import {
  catalog,
  generation,
  incompletePlan,
  initialPlan,
  MONDAY,
  repairedPlan,
  SATURDAY_MORNING,
  TUESDAY,
  TUESDAY_AFTERNOON,
  YANIS,
} from './guide.fixture';
import { emptyPlaces, findMission, hasAbsence, missionResult } from './mission';

const mission = { employeeId: YANIS, day: TUESDAY };

describe('Mission du guide', () => {
  it('désigne le cariste du mardi matin, lu dans le planning affiché', () => {
    expect(findMission(initialPlan, catalog)).toEqual(mission);
  });

  it('n’en propose pas quand aucun cariste ne travaille mardi matin', () => {
    const plan = generation({ assignments: [[TUESDAY_AFTERNOON, YANIS]] });

    expect(findMission(plan, catalog)).toBeUndefined();
  });

  it('reconnaît un calcul qui tient compte de l’absence', () => {
    expect(hasAbsence(repairedPlan, mission)).toBe(true);
    expect(hasAbsence(initialPlan, mission)).toBe(false);
  });

  it('nomme les places vides de la semaine', () => {
    expect(emptyPlaces(initialPlan, catalog)).toEqual([
      { date: '2027-01-02', shiftLabel: 'Matin', count: 1 },
    ]);
  });

  it('dit qui remplace l’absent, d’après le nouveau planning', () => {
    expect(missionResult({ before: initialPlan, after: repairedPlan }, catalog, mission)).toEqual({
      emptyForkliftPlaces: 0,
      replacements: [
        { firstName: 'Camille', shiftLabel: 'Matin', isMove: true },
        { firstName: 'Inès', shiftLabel: 'Après-midi', isMove: false },
      ],
    });
  });

  it('compte les places de cariste vides quand personne ne remplace l’absent', () => {
    const result = missionResult({ before: initialPlan, after: incompletePlan }, catalog, mission);

    expect(result).toEqual({ emptyForkliftPlaces: 1, replacements: [] });
  });

  it('ne compte pas la place vide d’un autre jour', () => {
    expect(emptyPlaces(initialPlan, catalog).some(({ date }) => date === MONDAY)).toBe(false);
    expect(initialPlan.problem.shifts.some(({ id }) => id === SATURDAY_MORNING)).toBe(true);
  });
});
