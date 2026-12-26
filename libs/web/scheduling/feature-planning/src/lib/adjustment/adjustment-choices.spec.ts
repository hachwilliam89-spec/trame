import type { AdjustmentCheckV1, ScheduleGenerationV1 } from '@trame/shared/contracts/scheduling';
import {
  DEMO_CATALOG,
  demoGeneration,
  FORKLIFT_LICENCE,
  personId,
} from '../comparison/demo-week.fixture';
import { planningFacts, type PlanningFacts } from '../planning-facts';
import { choiceView, possibleAdjustments, removalOf } from './adjustment-choices';
import {
  assignmentOf,
  checkOf,
  hoursToComplete,
  shiftIdOf,
  violation,
} from './adjusted-week.fixture';

describe('Choix proposés pour un ajustement (US-072)', () => {
  let generation: ScheduleGenerationV1;
  let facts: PlanningFacts;
  let tuesdayMorning: string;
  let saturdayMorning: string;

  beforeEach(() => {
    generation = demoGeneration('A');
    facts = planningFacts(generation, DEMO_CATALOG);
    tuesdayMorning = shiftIdOf(generation, 1, 'morning', 'forkliftDriver');
    saturdayMorning = shiftIdOf(generation, 5, 'morning', 'forkliftDriver');
  });

  const camille = personId('camille');

  it('BDD Donner : propose toutes les autres personnes, avec leurs heures avant et après', () => {
    const choices = possibleAdjustments(
      'give',
      { shiftId: tuesdayMorning, employeeId: camille },
      facts,
    );

    expect(choices).toHaveLength(11);
    expect(choices.map((choice) => choice.name)).not.toContain('Camille Laurent');
    expect(choices.find((choice) => choice.name === 'Inès Fabre')).toEqual({
      adjustment: {
        removed: [assignmentOf(tuesdayMorning, 'camille')],
        added: [assignmentOf(tuesdayMorning, 'ines')],
      },
      name: 'Inès Fabre',
      detail: '21 h → 28 h',
    });
  });

  it('BDD Affecter une place à pourvoir : écarte les personnes déjà sur ce créneau', () => {
    const choices = possibleAdjustments(
      'fill',
      { shiftId: saturdayMorning, employeeId: undefined },
      facts,
    );

    expect(choices).toHaveLength(10);
    expect(choices[0]?.adjustment).toEqual({
      removed: [],
      added: [assignmentOf(saturdayMorning, 'ines')],
    });
  });

  it('BDD Échanger : propose le créneau de quelqu’un d’autre, jamais un créneau déjà tenu', () => {
    const choices = possibleAdjustments(
      'swap',
      { shiftId: tuesdayMorning, employeeId: camille },
      facts,
    );
    const wednesday = shiftIdOf(generation, 2, 'morning', 'forkliftDriver');

    expect(choices).toContainEqual({
      adjustment: {
        removed: [assignmentOf(tuesdayMorning, 'camille'), assignmentOf(wednesday, 'yanis')],
        added: [assignmentOf(tuesdayMorning, 'yanis'), assignmentOf(wednesday, 'camille')],
      },
      name: 'Yanis Morel',
      detail: 'Contre mercredi matin · Cariste',
    });
    // Lundi et samedi matin, Camille Laurent et Yanis Morel sont déjà ensemble : rien à échanger.
    const yanisSlots = choices.filter((choice) => choice.name === 'Yanis Morel');
    expect(yanisSlots).toHaveLength(2);
  });

  it('BDD Déplacer : propose seulement les autres places à pourvoir', () => {
    const lucas = personId('lucas');
    const shiftId = shiftIdOf(generation, 1, 'morning', 'receiver');

    expect(possibleAdjustments('move', { shiftId, employeeId: lucas }, facts)).toEqual([
      {
        adjustment: {
          removed: [assignmentOf(shiftId, 'lucas')],
          added: [assignmentOf(saturdayMorning, 'lucas')],
        },
        name: 'Samedi matin · Cariste',
        detail: '06 h–13 h 20',
      },
    ]);
  });

  describe('une fois jugés par le moteur', () => {
    const missingLicence = (person: 'lucas' | 'sarah' | 'hugo' | 'lea') =>
      checkOf(
        violation('HABILITATION_REQUISE', person, [], {
          missingSkills: [{ skillId: FORKLIFT_LICENCE, expiredOn: null }],
        }),
      );

    function judged(checks: AdjustmentCheckV1[]) {
      const target = { shiftId: tuesdayMorning, employeeId: camille };
      const choices = possibleAdjustments('give', target, facts).slice(0, checks.length);
      return choiceView(choices, checks, facts);
    }

    it('sépare les choix possibles des refus, chacun avec sa raison', () => {
      const tooManyHours = violation('VOLUME_CONTRACTUEL', 'yanis', [], {
        measure: { measuredMinutes: 2520, limitMinutes: 2100 },
      });

      const view = judged([checkOf(tooManyHours), checkOf(hoursToComplete('camille', 1260, 1680))]);

      expect(view.possible.map((choice) => choice.name)).toEqual(['Inès Fabre']);
      expect(view.refused).toEqual([
        { name: 'Yanis Morel', reason: '42 h dans la semaine, son contrat s’arrête à 35 h' },
      ]);
      expect(view.refusedCount).toBe(1);
    });

    it('BDD Aucun choix possible : regroupe les personnes sans l’habilitation demandée', () => {
      const view = judged([
        checkOf(violation('INDISPONIBILITE', 'yanis', [tuesdayMorning])),
        checkOf(violation('INDISPONIBILITE', 'ines', [tuesdayMorning])),
        missingLicence('lucas'),
        missingLicence('sarah'),
        missingLicence('hugo'),
      ]);

      expect(view.possible).toEqual([]);
      expect(view.refusedCount).toBe(5);
      expect(view.refused).toEqual([
        { name: 'Yanis Morel', reason: 'En absence mardi matin' },
        { name: 'Inès Fabre', reason: 'En absence mardi matin' },
        {
          name: '3 personnes sans l’habilitation demandée',
          reason: 'Lucas Girard, Sarah Benali, Hugo Lemoine',
        },
      ]);
    });
  });

  it('retire la personne choisie, sans remplaçant', () => {
    expect(removalOf({ shiftId: tuesdayMorning, employeeId: camille })).toEqual({
      removed: [assignmentOf(tuesdayMorning, 'camille')],
      added: [],
    });
  });
});
