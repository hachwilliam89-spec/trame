import type { ScheduleGenerationV1 } from '@trame/shared/contracts/scheduling';
import { assignmentChanges } from './assignment-changes';
import { unchangedAssignmentsFact } from './change-facts';
import {
  DEMO_CATALOG,
  DEMO_NEEDS,
  DEMO_PLAN,
  demoGeneration,
  needsWith,
  planWithout,
  type Assignment,
} from './demo-week.fixture';
import {
  cancelled,
  recalculatedFrom,
  wholeDays,
  withAbsence,
  withExcluded,
  withLicenceExpiring,
  withLongShiftWarning,
  withLongerSlot,
  withRule,
} from './demo-week-changes.fixture';
import { generationPair } from './generation-pair';

const BEFORE = demoGeneration('avant');
const H30_REMOVED: Assignment[] = [
  { person: 'hugo', day: 0, slot: 'afternoon', position: 'orderPicker' },
  { person: 'mehdi', day: 3, slot: 'afternoon', position: 'orderPicker' },
  { person: 'lucas', day: 4, slot: 'morning', position: 'receiver' },
  { person: 'sarah', day: 5, slot: 'morning', position: 'orderPicker' },
];

function pairWith(after: ScheduleGenerationV1) {
  return generationPair(BEFORE, recalculatedFrom(after, BEFORE), DEMO_CATALOG);
}

/** Les faits de chaque affectation retirée, salarié par salarié. */
function removedFacts(after: ScheduleGenerationV1) {
  return assignmentChanges(pairWith(after)).employees.map((employee) => [
    employee.name,
    employee.removed.map((assignment) => assignment.facts),
  ]);
}

describe('faits rattachés aux changements (US-095)', () => {
  it('BDD : une absence : l’affectation retirée de Yanis Morel porte « Absent ce jour »', () => {
    const yanisMonday: Assignment = {
      person: 'yanis',
      day: 0,
      slot: 'morning',
      position: 'forkliftDriver',
    };
    const after = withAbsence(
      demoGeneration('absence', DEMO_NEEDS, planWithout(yanisMonday)),
      'yanis',
      wholeDays(0),
      420,
    );

    expect(removedFacts(after)).toEqual([['Yanis Morel', [['Absent ce jour']]]]);
  });

  it('BDD : une règle plus stricte : chaque affectation retirée porte « 35 h avant, au-dessus du nouveau maximum de 30 h »', () => {
    const after = withRule(demoGeneration('30 h', DEMO_NEEDS, planWithout(...H30_REMOVED)), {
      id: 'DUREE_HEBDOMADAIRE_MAX',
      maximumMinutes: 1800,
    });
    const fact = [['35 h avant, au-dessus du nouveau maximum de 30 h']];

    expect(removedFacts(after)).toEqual([
      ['Hugo Lemoine', fact],
      ['Mehdi Caron', fact],
      ['Lucas Girard', fact],
      ['Sarah Benali', fact],
    ]);
  });

  it('BDD : un besoin réduit, mêmes données : « Aucune affectation ne change »', () => {
    const reduced = pairWith(
      demoGeneration(
        'besoin',
        needsWith({ day: 5, slot: 'morning', position: 'forkliftDriver', required: 2 }),
      ),
    );
    const same = pairWith(demoGeneration('même'));

    expect(unchangedAssignmentsFact(reduced, assignmentChanges(reduced))).toBe(
      'Aucune affectation ne change',
    );
    expect(unchangedAssignmentsFact(same, assignmentChanges(same))).toBe(
      'Aucune affectation ne change',
    );
  });

  it('BDD : une valeur plus stricte, déjà respectée : le planning d’avant respecte déjà 12 h de repos', () => {
    const pair = pairWith(
      withRule(demoGeneration('repos'), { id: 'REPOS_QUOTIDIEN_MIN', minimumMinutes: 720 }),
    );

    expect(unchangedAssignmentsFact(pair, assignmentChanges(pair))).toBe(
      'Aucune affectation ne change : le planning d’avant respecte déjà 12 h de repos, vérifié par le moteur',
    );
  });

  it('ne prête rien au planning d’avant quand une autre donnée change avec la règle', () => {
    // Le matin passe de 8 h à 7 h effectives quand le plafond quotidien descend à 7 h : les mêmes
    // affectations restent possibles, mais le planning d'avant comptait des créneaux de 8 h.
    const eightHourMornings = withLongerSlot(demoGeneration('avant'), 'morning', 60);
    const after = withRule(demoGeneration('7 h'), {
      id: 'DUREE_QUOTIDIENNE_MAX',
      maximumMinutes: 420,
    });
    const pair = generationPair(
      eightHourMornings,
      recalculatedFrom(after, eightHourMornings),
      DEMO_CATALOG,
    );

    expect(unchangedAssignmentsFact(pair, assignmentChanges(pair))).toBe(
      'Aucune affectation ne change',
    );
  });

  it('ne prête rien au planning d’avant quand le calcul d’après n’a rien prouvé', () => {
    const pair = pairWith(
      cancelled(
        withRule(demoGeneration('repos'), { id: 'REPOS_QUOTIDIEN_MIN', minimumMinutes: 720 }),
      ),
    );

    expect(unchangedAssignmentsFact(pair, assignmentChanges(pair))).toBe(
      'Aucune affectation ne change',
    );
  });

  it('ne dit rien quand une affectation change', () => {
    const pair = pairWith(demoGeneration('30 h', DEMO_NEEDS, planWithout(...H30_REMOVED)));

    expect(unchangedAssignmentsFact(pair, assignmentChanges(pair))).toBeUndefined();
  });

  it('dit le besoin et les horaires qui ont changé sur la case de l’affectation', () => {
    const leaSaturday: Assignment = {
      person: 'lea',
      day: 5,
      slot: 'morning',
      position: 'orderPicker',
    };
    const added = assignmentChanges(
      pairWith(
        demoGeneration(
          'après',
          needsWith({ day: 5, slot: 'morning', position: 'orderPicker', required: 3 }),
          [...DEMO_PLAN, leaSaturday],
        ),
      ),
    );
    const longer = withLongerSlot(
      demoGeneration(
        'après',
        DEMO_NEEDS,
        planWithout({ person: 'lucas', day: 0, slot: 'morning', position: 'receiver' }),
      ),
      'morning',
      60,
    );

    expect(added.employees[0]?.added.map((assignment) => assignment.facts)).toEqual([
      ['Besoin passé de 2 à 3'],
    ]);
    expect(removedFacts(longer)).toEqual([
      ['Lucas Girard', [['Horaires changés : matin 06 h–14 h 20']]],
    ]);
  });

  it('dit une habilitation échue avant le jour du créneau', () => {
    const afternoonsOfInes: Assignment[] = [
      { person: 'ines', day: 1, slot: 'afternoon', position: 'forkliftDriver' },
      { person: 'ines', day: 2, slot: 'afternoon', position: 'forkliftDriver' },
    ];
    const after = withLicenceExpiring(
      demoGeneration('après', DEMO_NEEDS, planWithout(...afternoonsOfInes)),
      'ines',
      '2026-12-07',
    );
    const fact = ['CACES R489 catégorie 3 échu le lun. 7'];

    expect(removedFacts(after)).toEqual([['Inès Fabre', [fact, fact]]]);
  });

  it('dit un créneau que personne ne peut tenir, et un salarié hors du calcul', () => {
    const inesMonday: Assignment = {
      person: 'ines',
      day: 0,
      slot: 'afternoon',
      position: 'forkliftDriver',
    };
    const mondayAfternoonDrivers = 3;
    const tooLong = withLongShiftWarning(
      demoGeneration('après', DEMO_NEEDS, planWithout(inesMonday)),
      mondayAfternoonDrivers,
    );
    const withoutJulien = DEMO_PLAN.filter((assignment) => assignment.person !== 'julien');
    const excluded = withExcluded(
      demoGeneration('après', DEMO_NEEDS, withoutJulien),
      'julien',
      'ABSENCE_VALUATION_TO_DEFINE',
    );
    const outside = ['Hors du calcul : durée d’absence à définir'];

    expect(removedFacts(tooLong)).toEqual([
      [
        'Inès Fabre',
        [['8 h effectives pour 7 h au plus par jour : personne ne peut tenir ce créneau']],
      ],
    ]);
    expect(removedFacts(excluded)).toEqual([
      ['Julien Faure', [outside, outside, outside, outside]],
    ]);
  });
});
