import type { ScheduleGenerationV1 } from '@trame/shared/contracts/scheduling';
import {
  DEMO_CATALOG,
  DEMO_NEEDS,
  DEMO_PLAN,
  demoGeneration,
  needsWith,
  personId,
  planWithout,
  type Assignment,
} from './demo-week.fixture';
import {
  recalculatedFrom,
  wholeDays,
  withAbsence,
  withContract,
  withRule,
} from './demo-week-changes.fixture';
import { generationPair } from './generation-pair';
import { hoursChanges } from './hours-changes';

const BEFORE = demoGeneration('avant');

function changesTo(after: ScheduleGenerationV1) {
  return hoursChanges(generationPair(BEFORE, recalculatedFrom(after, BEFORE), DEMO_CATALOG));
}

/** `[nom, heures, repère, borne]`. */
function rows(after: ScheduleGenerationV1) {
  return changesTo(after).map((change) => [
    change.name,
    change.hoursLabel,
    change.landmark,
    change.boundLabel,
  ]);
}

describe('heures face au contrat (US-095)', () => {
  it('BDD : une absence : Yanis Morel, 28 h → 21 h, au minimum restant de son contrat', () => {
    const after = withAbsence(
      demoGeneration(
        'absence',
        DEMO_NEEDS,
        planWithout({ person: 'yanis', day: 0, slot: 'morning', position: 'forkliftDriver' }),
      ),
      'yanis',
      wholeDays(0),
      420,
    );

    expect(changesTo(after)).toEqual([
      {
        employeeId: personId('yanis'),
        name: 'Yanis Morel',
        hoursLabel: '28 h → 21 h',
        landmark: 'au minimum restant de son contrat',
        boundLabel: '21 h, après 7 h d’absence',
      },
    ]);
  });

  it('BDD : une règle plus stricte : 35 h → 28 h, au minimum de leur contrat', () => {
    const after = withRule(
      demoGeneration(
        '30 h',
        DEMO_NEEDS,
        planWithout(
          { person: 'hugo', day: 0, slot: 'afternoon', position: 'orderPicker' },
          { person: 'mehdi', day: 3, slot: 'afternoon', position: 'orderPicker' },
          { person: 'lucas', day: 4, slot: 'morning', position: 'receiver' },
          { person: 'sarah', day: 5, slot: 'morning', position: 'orderPicker' },
        ),
      ),
      { id: 'DUREE_HEBDOMADAIRE_MAX', maximumMinutes: 1800 },
    );
    const atMinimum = ['35 h → 28 h', 'au minimum de son contrat', '28 h'];

    expect(rows(after)).toEqual([
      ['Hugo Lemoine', ...atMinimum],
      ['Lucas Girard', ...atMinimum],
      ['Mehdi Caron', ...atMinimum],
      ['Sarah Benali', ...atMinimum],
    ]);
  });

  it('situe les heures au maximum du contrat, au maximum hebdomadaire ou dans la plage', () => {
    const fifthShift = (person: Assignment['person']): Assignment => ({
      person,
      day: 4,
      slot: 'afternoon',
      position: 'orderPicker',
    });
    const needs = needsWith({ day: 4, slot: 'afternoon', position: 'orderPicker', required: 5 });
    const plan = [...DEMO_PLAN, fifthShift('julien'), fifthShift('lea')];
    const widened = withContract(demoGeneration('après', needs, plan), 'lea', {
      weeklyMinutesMin: 1680,
      weeklyMinutesMax: 2400,
    });

    expect(rows(widened)).toEqual([
      ['Julien Faure', '28 h → 35 h', 'au maximum de son contrat', '35 h'],
      ['Léa Rousseau', '28 h → 35 h', 'dans la plage de son contrat', '28–40 h'],
    ]);
    expect(rows(withRule(widened, { id: 'DUREE_HEBDOMADAIRE_MAX', maximumMinutes: 2100 }))).toEqual(
      [
        ['Julien Faure', '28 h → 35 h', 'au maximum de son contrat', '35 h'],
        ['Léa Rousseau', '28 h → 35 h', 'au maximum hebdomadaire', '35 h'],
      ],
    );
  });

  it('ne montre que les salariés dont les heures changent', () => {
    expect(changesTo(demoGeneration('même'))).toEqual([]);
  });
});
