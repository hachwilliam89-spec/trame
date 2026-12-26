import type { ScheduleGenerationV1 } from '@trame/shared/contracts/scheduling';
import {
  DEMO_CATALOG,
  demoGeneration,
  FORKLIFT_LICENCE,
  type Position,
  type Slot,
} from '../comparison/demo-week.fixture';
import { planningFacts, type PlanningFacts } from '../planning-facts';
import { adjustmentLabel, refusalReason } from './adjustment-text';
import {
  assignmentOf,
  checkOf,
  hoursToComplete,
  shiftIdOf,
  violation,
} from './adjusted-week.fixture';

describe('Textes des ajustements (US-072)', () => {
  let generation: ScheduleGenerationV1;
  let facts: PlanningFacts;

  beforeEach(() => {
    generation = demoGeneration('A');
    facts = planningFacts(generation, DEMO_CATALOG);
  });

  function shiftId(day: number, slot: Slot, position: Position = 'forkliftDriver'): string {
    return shiftIdOf(generation, day, slot, position);
  }

  function measure(measuredMinutes: number, limitMinutes: number) {
    return { measure: { measuredMinutes, limitMinutes } };
  }

  it('BDD Repos trop court : 9 h 10 pour 11 h au minimum, entre deux créneaux nommés', () => {
    const shifts = [shiftId(0, 'afternoon'), shiftId(1, 'morning')];
    const check = checkOf(violation('REPOS_QUOTIDIEN_MIN', 'ines', shifts, measure(550, 660)));

    expect(refusalReason(check, facts)).toBe(
      '9 h 10 de repos entre lundi après-midi et mardi matin, 11 h au minimum',
    );
  });

  it('nomme les deux créneaux d’une même journée trop proches', () => {
    const shifts = [shiftId(0, 'morning'), shiftId(0, 'afternoon')];
    const check = checkOf(violation('REPOS_QUOTIDIEN_MIN', 'camille', shifts, measure(10, 660)));

    expect(refusalReason(check, facts)).toBe(
      '10 min de repos entre lundi matin et lundi après-midi, 11 h au minimum',
    );
  });

  it('BDD Habilitation expirée : donne sa date ; jamais détenue : la nomme', () => {
    const missing = (expiredOn: string | null) =>
      checkOf(
        violation('HABILITATION_REQUISE', 'ines', [shiftId(5, 'morning')], {
          missingSkills: [{ skillId: FORKLIFT_LICENCE, expiredOn }],
        }),
      );

    expect(refusalReason(missing('2026-12-09'), facts)).toBe(
      'CACES R489 catégorie 3 expirée depuis le 9 décembre',
    );
    expect(refusalReason(missing(null), facts)).toBe('Sans CACES R489 catégorie 3');
  });

  it('BDD Heures au-dessus du contrat : donne les heures et le maximum', () => {
    const check = checkOf(violation('VOLUME_CONTRACTUEL', 'camille', [], measure(2520, 2100)));

    expect(refusalReason(check, facts)).toBe('42 h dans la semaine, son contrat s’arrête à 35 h');
  });

  it('donne les faits des autres règles', () => {
    const monday = [shiftId(0, 'morning'), shiftId(0, 'afternoon')];
    const reasons = [
      violation('UN_SEUL_SHIFT', 'camille', monday),
      violation('INDISPONIBILITE', 'camille', [shiftId(0, 'morning')]),
      violation('DUREE_QUOTIDIENNE_MAX', 'camille', monday, measure(840, 600)),
      violation('DUREE_HEBDOMADAIRE_MAX', 'camille', monday, measure(2940, 2880)),
    ].map((found) => refusalReason(checkOf(found), facts));

    expect(reasons).toEqual([
      'Lundi matin et lundi après-midi se chevauchent',
      'En absence lundi matin',
      '14 h de travail lundi, 10 h au maximum',
      '49 h dans la semaine, 48 h au maximum',
    ]);
  });

  it('cite d’abord l’habilitation, puis compte les autres règles, sans les heures à compléter', () => {
    const check = checkOf(
      violation('VOLUME_CONTRACTUEL', 'camille', [], measure(2520, 2100)),
      violation('HABILITATION_REQUISE', 'camille', [shiftId(0, 'morning')], {
        missingSkills: [{ skillId: FORKLIFT_LICENCE, expiredOn: null }],
      }),
      violation('DUREE_HEBDOMADAIRE_MAX', 'camille', [], measure(2940, 2880)),
      hoursToComplete('yanis', 1260, 1680),
    );

    expect(refusalReason(check, facts)).toBe('Sans CACES R489 catégorie 3 · et 2 autres règles');
  });

  it('nomme chaque type d’ajustement', () => {
    const monday = shiftId(0, 'morning');
    const tuesday = shiftId(1, 'morning');
    const label = (removed: [string, 'yanis' | 'ines'][], added: [string, 'yanis' | 'ines'][]) =>
      adjustmentLabel(
        {
          removed: removed.map(([shift, person]) => assignmentOf(shift, person)),
          added: added.map(([shift, person]) => assignmentOf(shift, person)),
        },
        facts,
      );

    expect(label([[monday, 'yanis']], [[monday, 'ines']])).toBe(
      'Lundi matin : Yanis Morel → Inès Fabre',
    );
    expect(label([[monday, 'yanis']], [[tuesday, 'yanis']])).toBe(
      'Yanis Morel : lundi matin → mardi matin',
    );
    expect(label([[monday, 'yanis']], [])).toBe('Lundi matin : Yanis Morel, retrait');
    expect(label([], [[monday, 'ines']])).toBe('Lundi matin : Inès Fabre, ajout');
    expect(
      label(
        [
          [monday, 'yanis'],
          [tuesday, 'ines'],
        ],
        [
          [monday, 'ines'],
          [tuesday, 'yanis'],
        ],
      ),
    ).toBe('Échange : Yanis Morel (lundi matin) et Inès Fabre (mardi matin)');
  });
});
