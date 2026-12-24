import {
  calculatedNeeds,
  calculatedRules,
  needKey,
  scenarioModifications,
  type ScenarioModification,
  type ScenarioValues,
} from '@trame/web/scheduling/data-access';
import {
  DEMO_CATALOG,
  dateOf,
  demoGeneration,
  positionId,
  templateId,
} from '../comparison/demo-week.fixture';
import { LEGAL_PARAMETERS } from './scenario-parameters.fixture';
import {
  lockedRuleLabels,
  modificationLines,
  needDays,
  needGroups,
  refusalNotice,
  ruleRows,
} from './scenario-view';

const SATURDAY = dateOf(5);
const problem = demoGeneration('A').problem;
const saturdayForklift = needKey({
  date: SATURDAY,
  shiftTemplateId: templateId('morning'),
  positionId: positionId('forkliftDriver'),
});

function valuesWith(values: ScenarioValues, key: string, value: number): ScenarioValues {
  return new Map([...values, [key, value]]);
}
function modificationsOf(needs: ScenarioValues, rules: ScenarioValues): ScenarioModification[] {
  return scenarioModifications(problem, needs, rules);
}

describe('Présentation du scénario modifiable (US-094)', () => {
  const needs = calculatedNeeds(problem);
  const rules = calculatedRules(problem);
  const lessForklift = valuesWith(needs, saturdayForklift, 2);
  const shorterWeek = valuesWith(rules, 'DUREE_HEBDOMADAIRE_MAX', 1800);

  it('BDD : nomme un besoin réduit et une règle durcie, avec les deux valeurs', () => {
    const lines = modificationLines(modificationsOf(lessForklift, shorterWeek), DEMO_CATALOG);

    expect(lines).toEqual([
      {
        key: saturdayForklift,
        kind: 'need',
        text: 'Cariste, sam. 12 matin : 3 → 2',
        before: 3,
      },
      {
        key: 'DUREE_HEBDOMADAIRE_MAX',
        kind: 'rule',
        text: 'Durée maximale par semaine : 48 h → 30 h',
        before: 2880,
      },
    ]);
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

    const lines = modificationLines(modificationsOf(current, rules).reverse(), DEMO_CATALOG);

    expect(lines.map((line) => line.text)).toEqual([
      'Cariste, lun. 7 matin : 2 → 3',
      'Préparateur de commandes, lun. 7 matin : 4 → 5',
      'Cariste, lun. 7 après-midi : 1 → 2',
      'Cariste, sam. 12 matin : 3 → 2',
    ]);
  });

  it('marque les jours dont un besoin est modifié', () => {
    const days = needDays('2026-12-07', modificationsOf(lessForklift, shorterWeek));

    expect(days.map((day) => `${day.shortName} ${day.dayOfMonth}`)).toEqual([
      'Lun 7',
      'Mar 8',
      'Mer 9',
      'Jeu 10',
      'Ven 11',
      'Sam 12',
      'Dim 13',
    ]);
    expect(days.filter((day) => day.isModified).map((day) => day.date)).toEqual([SATURDAY]);
  });

  it('propose chaque poste de chaque créneau, y compris sans besoin', () => {
    const groups = needGroups(
      SATURDAY,
      DEMO_CATALOG,
      lessForklift,
      modificationsOf(lessForklift, rules),
    );

    expect(groups.map((group) => group.label)).toEqual(['Matin', 'Après-midi']);
    expect(groups[0]?.rows[0]).toMatchObject({
      key: saturdayForklift,
      label: 'Cariste',
      groupLabel: 'Cariste, Matin, sam. 12',
      value: 2,
      valueLabel: '2',
      previousLabel: 'avant : 3',
      minimum: 0,
    });
    expect(groups[1]?.rows.map((row) => [row.value, row.previousLabel])).toEqual([
      [0, ''],
      [0, ''],
      [0, ''],
    ]);
  });

  it('BDD : montre la limite légale et sa référence, et borne chaque règle à la loi', () => {
    const rows = ruleRows(LEGAL_PARAMETERS, shorterWeek, modificationsOf(needs, shorterWeek));

    expect(rows.map((row) => [row.label, row.valueLabel, row.previousLabel])).toEqual([
      ['Durée maximale par semaine', '30 h', 'avant : 48 h'],
      ['Durée maximale par jour', '10 h', ''],
      ['Repos entre deux journées', '11 h', ''],
    ]);
    expect(rows[2]).toMatchObject({
      detail: 'Loi : 11 h au moins (C. trav. art. L3131-1)',
      value: 660,
      minimum: 660,
      maximum: 780,
    });
    expect(rows[0]?.detail).toBe('Loi : 48 h au plus (C. trav. art. L3121-20)');
  });

  it('nomme les règles toujours appliquées, sans réglage', () => {
    expect(lockedRuleLabels(LEGAL_PARAMETERS)).toEqual([
      'Habilitation requise pour le poste',
      'Un seul créneau à la fois',
      'Volume prévu au contrat',
      'Indisponibilité pendant une absence',
    ]);
  });

  it('BDD : dit qu’une donnée a changé ailleurs et propose de remettre la valeur', () => {
    const refusal = { reason: 'conflict' as const, values: new Map([[saturdayForklift, 2]]) };

    expect(refusalNotice('need', refusal, DEMO_CATALOG)).toEqual({
      title: 'Ces besoins ont changé entre-temps.',
      text: 'Votre dernière valeur (Cariste, sam. 12 matin : 2) n’a pas été enregistrée. Les valeurs actuelles sont affichées.',
      actionLabel: 'Remettre ma valeur',
    });
  });

  it('BDD : dit qu’une modification non enregistrée ne compte pas, et permet de réessayer', () => {
    const refusal = { reason: 'failed' as const, values: new Map([['REPOS_QUOTIDIEN_MIN', 720]]) };

    expect(refusalNotice('rule', refusal, DEMO_CATALOG)).toEqual({
      title: 'La modification n’est pas enregistrée.',
      text: 'Elle ne compte pas dans le prochain calcul (Repos entre deux journées : 12 h).',
      actionLabel: 'Réessayer',
    });
  });

  it('ne propose pas de renvoyer une valeur que l’API refuse', () => {
    const refusal = { reason: 'refused' as const, values: new Map([['REPOS_QUOTIDIEN_MIN', 60]]) };

    expect(refusalNotice('rule', refusal, DEMO_CATALOG).actionLabel).toBeUndefined();
  });
});
