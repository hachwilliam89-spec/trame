import type { ScheduleGenerationV1 } from '@trame/shared/contracts/scheduling';
import { DEMO_CATALOG, demoGeneration, personId } from '../comparison/demo-week.fixture';
import { planningView } from '../planning-view';
import { adjustmentChanges } from './adjustment-changes';
import { assignmentOf, draftOf, hoursToComplete, shiftIdOf } from './adjusted-week.fixture';

describe('Planning ajusté à la main (US-072)', () => {
  let generation: ScheduleGenerationV1;
  let mondayMorning: string;
  let saturdayMorning: string;

  beforeEach(() => {
    generation = demoGeneration('A');
    mondayMorning = shiftIdOf(generation, 0, 'morning', 'forkliftDriver');
    saturdayMorning = shiftIdOf(generation, 5, 'morning', 'forkliftDriver');
  });

  /** Yanis Morel quitte le lundi matin : 21 h au lieu de 28 h. */
  function withoutYanisOnMonday() {
    const adjustment = { removed: [assignmentOf(mondayMorning, 'yanis')], added: [] };
    return draftOf(generation, [adjustment], [hoursToComplete('yanis', 1260, 1680)]);
  }

  it('BDD Retirer sans remplaçant : la place apparaît à pourvoir, manques et couverture suivent', () => {
    const view = planningView(generation, DEMO_CATALOG, withoutYanisOnMonday());

    expect(view.summary.assignedPlaces).toBe(49);
    expect(view.summary.missingPlaces).toBe(2);
    expect(view.summary.plannedHoursLabel).toBe('343 h');
    expect(view.openPlaces.map((place) => [place.date, place.positionName, place.count])).toEqual([
      ['2026-12-07', 'Cariste', 1],
      ['2026-12-12', 'Cariste', 1],
    ]);
  });

  it('BDD Heures à compléter : cite la personne, compte une règle à revoir', () => {
    const view = planningView(generation, DEMO_CATALOG, withoutYanisOnMonday());
    const yanis = view.team.find((row) => row.employeeId === personId('yanis'));

    expect(yanis?.plannedLabel).toBe('21 h');
    expect(yanis?.toCompleteLabel).toBe('7 h à compléter');
    expect(view.summary.checkedRulesLabel).toBe('6 / 7');
    expect(view.summary.hasRuleToReview).toBe(true);
    expect(view.adjustment).toEqual({
      label: 'Ajusté à la main · 1 ajustement',
      isIncomplete: true,
      message: 'Planning ajusté à la main. À compléter : Yanis Morel, 21 h sur 28 h au minimum.',
    });
  });

  it('dit que toutes les règles passent quand plus rien n’est à compléter', () => {
    const adjustment = { removed: [], added: [assignmentOf(saturdayMorning, 'ines')] };
    const view = planningView(generation, DEMO_CATALOG, draftOf(generation, [adjustment]));

    expect(view.summary.checkedRulesLabel).toBe('7 règles');
    expect(view.adjustment).toEqual({
      label: 'Ajusté à la main · 1 ajustement',
      isIncomplete: false,
      message: 'Planning ajusté à la main. Les 7 règles du moteur sont respectées.',
    });
  });

  it('BDD Revenir au planning calculé : un brouillon sans ajustement ne se distingue pas du calcul', () => {
    const view = planningView(generation, DEMO_CATALOG, draftOf(generation, []));

    expect(view.adjustment).toBeUndefined();
    expect(view.summary.engineLabel).toBe('Proposé par le moteur · 1,8 s');
  });

  it('garde chaque salarié dans son groupe du calcul, pour que sa ligne ne bouge pas', () => {
    const days = [0, 2, 4, 5].map((day) => shiftIdOf(generation, day, 'morning', 'forkliftDriver'));
    const removed = days.map((shiftId) => assignmentOf(shiftId, 'yanis'));
    const view = planningView(
      generation,
      DEMO_CATALOG,
      draftOf(generation, [{ removed, added: [] }]),
    );

    const drivers = view.groups.find((group) => group.title === 'Cariste');
    expect(drivers?.rows.map((row) => row.name)).toContain('Yanis Morel');
  });

  it('marque « Retiré » et « Ajouté » les cases qui diffèrent du planning calculé', () => {
    const adjustment = {
      removed: [assignmentOf(mondayMorning, 'yanis')],
      added: [assignmentOf(mondayMorning, 'lucas')],
    };
    const changes = adjustmentChanges(generation, draftOf(generation, [adjustment]));

    expect([...changes.cells]).toEqual([
      [`${personId('yanis')}/2026-12-07`, ['Retiré']],
      [`${personId('lucas')}/2026-12-07`, ['Ajouté']],
    ]);
  });

  it('ne marque pas une case revenue à son état calculé', () => {
    const yanis = assignmentOf(mondayMorning, 'yanis');
    const draft = draftOf(generation, [
      { removed: [yanis], added: [] },
      { removed: [], added: [yanis] },
    ]);

    expect(adjustmentChanges(generation, draft).cells.size).toBe(0);
  });
});
