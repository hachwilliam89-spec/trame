import { assignmentChanges } from './assignment-changes';
import { comparisonSummary } from './comparison-summary';
import {
  DEMO_CATALOG,
  DEMO_NEEDS,
  DEMO_PLAN,
  demoGeneration,
  needsWith,
  planWithout,
  type Assignment,
  type Need,
} from './demo-week.fixture';
import { generationPair } from './generation-pair';

const BEFORE = {
  assignedPlaces: 50,
  requiredPlaces: 51,
  missingPlaces: 1,
  plannedHoursLabel: '350 h',
};

function summaryAfter(plan: readonly Assignment[], needs: readonly Need[] = DEMO_NEEDS) {
  const pair = generationPair(
    demoGeneration('avant'),
    demoGeneration('après', needs, plan),
    DEMO_CATALOG,
  );
  return comparisonSummary(pair, assignmentChanges(pair));
}

describe('résumé de la comparaison, avant → après (US-095)', () => {
  it('BDD : une absence : 49 places pourvues sur 51 au lieu de 50, 343 h au lieu de 350 h', () => {
    const summary = summaryAfter(
      planWithout({ person: 'yanis', day: 0, slot: 'morning', position: 'forkliftDriver' }),
    );

    expect(summary).toEqual({
      before: BEFORE,
      after: {
        assignedPlaces: 49,
        requiredPlaces: 51,
        missingPlaces: 2,
        plannedHoursLabel: '343 h',
      },
      assignments: { removed: 1, added: 0, moved: 0, unchanged: 49 },
    });
  });

  it('BDD : un besoin réduit : 50 places pourvues sur 50, aucun manque', () => {
    const summary = summaryAfter(
      DEMO_PLAN,
      needsWith({ day: 5, slot: 'morning', position: 'forkliftDriver', required: 2 }),
    );

    expect(summary.after).toEqual({
      assignedPlaces: 50,
      requiredPlaces: 50,
      missingPlaces: 0,
      plannedHoursLabel: '350 h',
    });
    expect(summary.assignments).toEqual({ removed: 0, added: 0, moved: 0, unchanged: 50 });
  });

  it('BDD : une règle plus stricte : 46 places pourvues sur 51 et 5 places non pourvues', () => {
    const summary = summaryAfter(
      planWithout(
        { person: 'hugo', day: 0, slot: 'afternoon', position: 'orderPicker' },
        { person: 'mehdi', day: 3, slot: 'afternoon', position: 'orderPicker' },
        { person: 'lucas', day: 4, slot: 'morning', position: 'receiver' },
        { person: 'sarah', day: 5, slot: 'morning', position: 'orderPicker' },
      ),
    );

    expect(summary.after).toEqual({
      assignedPlaces: 46,
      requiredPlaces: 51,
      missingPlaces: 5,
      plannedHoursLabel: '322 h',
    });
    expect(summary.assignments).toEqual({ removed: 4, added: 0, moved: 0, unchanged: 46 });
  });

  it('BDD : mêmes données, même planning : les chiffres ne bougent pas', () => {
    const summary = summaryAfter(DEMO_PLAN);

    expect(summary.after).toEqual(BEFORE);
    expect(summary.before).toEqual(BEFORE);
  });
});
