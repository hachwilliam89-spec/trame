import {
  calculatedNeeds,
  calculatedRules,
  needKey,
  scenarioModifications,
  type AnyModification,
  type ScenarioValues,
} from '@trame/web/scheduling/data-access';
import {
  DEMO_CATALOG,
  dateOf,
  demoGeneration,
  personId,
  positionId,
  templateId,
} from '../comparison/demo-week.fixture';
import { modificationLines } from './modification-lines';

const MONDAY = '2026-12-07';
const problem = demoGeneration('A').problem;
const saturdayForklift = needKey({
  date: dateOf(5),
  shiftTemplateId: templateId('morning'),
  positionId: positionId('forkliftDriver'),
});
const needs = calculatedNeeds(problem);
const rules = calculatedRules(problem);
const lessForklift = valuesWith(needs, saturdayForklift, 2);
const shorterWeek = valuesWith(rules, 'DUREE_HEBDOMADAIRE_MAX', 1800);
const morningHours = {
  startTime: '06:00',
  endTime: '13:20',
  breakStartTime: '10:00',
  breakMinutes: 20,
};
const mondayOff = { startsAt: '2026-12-06T23:00:00Z', endsAt: '2026-12-07T23:00:00Z' };

function texts(modifications: AnyModification[]): string[] {
  return modificationLines(modifications, DEMO_CATALOG, MONDAY).map((line) => line.text);
}
function valuesWith(values: ScenarioValues, key: string, value: number): ScenarioValues {
  return new Map([...values, [key, value]]);
}
function valueModifications(current: ScenarioValues, currentRules: ScenarioValues) {
  return scenarioModifications(problem, current, currentRules);
}

describe('Liste des modifications (US-094)', () => {
  it('BDD : nomme une absence, un besoin, des horaires et une règle, dans cet ordre', () => {
    const absence: AnyModification = {
      kind: 'absence',
      change: 'deleted',
      key: 'absence',
      period: { employeeId: personId('yanis'), ...mondayOff },
    };
    const slot: AnyModification = {
      kind: 'slot',
      key: templateId('morning'),
      before: morningHours,
      after: { ...morningHours, endTime: '14:20' },
    };

    expect(
      texts([...valueModifications(lessForklift, shorterWeek).reverse(), slot, absence]),
    ).toEqual([
      'Yanis Morel, absence supprimée le lun. 7 (journée)',
      'Cariste, sam. 12 matin : 3 → 2',
      'Matin : 06:00–13:20 → 06:00–14:20',
      'Durée maximale par semaine : 48 h → 30 h',
    ]);
  });

  it('ne propose pas de rétablir une absence dont le calcul ne garde pas la période', () => {
    const [line] = modificationLines(
      [
        {
          kind: 'absence',
          change: 'returned',
          key: 'absence/camille/returned',
          employeeId: personId('camille'),
        },
      ],
      DEMO_CATALOG,
      MONDAY,
    );

    expect(line?.text).toBe('Camille Laurent, absence à valoriser supprimée');
    expect(line?.canRestore).toBe(false);
  });

  it('range les besoins modifiés par jour, puis par créneau et par poste', () => {
    const monday = (slot: 'morning' | 'afternoon', position: 'forkliftDriver' | 'orderPicker') =>
      needKey({
        date: dateOf(0),
        shiftTemplateId: templateId(slot),
        positionId: positionId(position),
      });
    let current = lessForklift;
    current = valuesWith(current, monday('afternoon', 'forkliftDriver'), 2);
    current = valuesWith(current, monday('morning', 'orderPicker'), 5);
    current = valuesWith(current, monday('morning', 'forkliftDriver'), 3);

    expect(texts(valueModifications(current, rules).reverse())).toEqual([
      'Cariste, lun. 7 matin : 2 → 3',
      'Préparateur de commandes, lun. 7 matin : 4 → 5',
      'Cariste, lun. 7 après-midi : 1 → 2',
      'Cariste, sam. 12 matin : 3 → 2',
    ]);
  });
});
