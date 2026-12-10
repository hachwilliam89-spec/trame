import { ADJUSTABLE_RULES, LOCKED_RULE_IDS } from './adjustable-rules';
import { RuleValueOutOfBoundsError } from './site-rule-parameters.errors';
import { SiteRuleParameters, type RuleValues } from './site-rule-parameters';

const ORGANIZATION_ID = '0190f0a0-0000-7000-8000-00000000000a';
const SITE_ID = '0190f0a0-0000-7000-8000-0000000000d1';
const MANAGER_ID = '0190f0a0-0000-7000-8000-0000000000a2';
const NOW = Temporal.Instant.from('2026-12-10T10:00:00Z');

const legalValues: RuleValues = {
  REPOS_QUOTIDIEN_MIN: 11 * 60,
  DUREE_QUOTIDIENNE_MAX: 10 * 60,
  DUREE_HEBDOMADAIRE_MAX: 48 * 60,
};

function defaults(): SiteRuleParameters {
  return SiteRuleParameters.legalDefaults(ORGANIZATION_ID, SITE_ID);
}

describe('SiteRuleParameters (US-094, première tranche d’US-040)', () => {
  it('BDD : un site sans paramètre applique les valeurs légales, à la révision 0', () => {
    const parameters = defaults();

    expect(parameters.values).toEqual(legalValues);
    expect(parameters.revision).toBe(0);
    expect(parameters.updatedAt).toBeUndefined();
  });

  it('BDD : une règle plus stricte passe à la révision suivante, avec qui et quand', () => {
    const redefined = defaults().redefine(
      { ...legalValues, DUREE_HEBDOMADAIRE_MAX: 30 * 60 },
      NOW,
      MANAGER_ID,
    );

    expect(redefined.values.DUREE_HEBDOMADAIRE_MAX).toBe(1800);
    expect(redefined.revision).toBe(1);
    expect(redefined.updatedAt?.equals(NOW)).toBe(true);
    expect(redefined.updatedBy).toBe(MANAGER_ID);
  });

  it('fait avancer la révision même quand rien ne change', () => {
    expect(defaults().redefine(legalValues, NOW, MANAGER_ID).revision).toBe(1);
  });

  it.each([
    ['un repos quotidien de 9 h, sous le minimum légal', 'REPOS_QUOTIDIEN_MIN', 9 * 60],
    ['un repos quotidien de 14 h, au-delà de la démo', 'REPOS_QUOTIDIEN_MIN', 14 * 60],
    ['une durée quotidienne de 11 h, au-delà du maximum légal', 'DUREE_QUOTIDIENNE_MAX', 11 * 60],
    ['une durée quotidienne de 6 h', 'DUREE_QUOTIDIENNE_MAX', 6 * 60],
    ['une durée hebdomadaire de 50 h, au-delà du maximum légal', 'DUREE_HEBDOMADAIRE_MAX', 50 * 60],
    ['une durée hebdomadaire de 27 h', 'DUREE_HEBDOMADAIRE_MAX', 27 * 60],
    ['une valeur non entière', 'DUREE_HEBDOMADAIRE_MAX', 1800.5],
  ])('BDD : refuse %s', (_case, ruleId, minutes) => {
    const values = { ...legalValues, [ruleId]: minutes };

    expect(() => defaults().redefine(values, NOW, MANAGER_ID)).toThrow(RuleValueOutOfBoundsError);
  });

  it('dit, en refusant, la limite légale et sa référence', () => {
    const values = { ...legalValues, REPOS_QUOTIDIEN_MIN: 9 * 60 };

    expect(() => defaults().redefine(values, NOW, MANAGER_ID)).toThrow(
      'Repos quotidien : entre 11 h et 13 h. Minimum légal : 11 h (C. trav. art. L3131-1).',
    );
  });

  it.each([
    ['le repos quotidien', 'REPOS_QUOTIDIEN_MIN', 11 * 60, 13 * 60],
    ['la durée quotidienne', 'DUREE_QUOTIDIENNE_MAX', 7 * 60, 10 * 60],
    ['la durée hebdomadaire', 'DUREE_HEBDOMADAIRE_MAX', 28 * 60, 48 * 60],
  ])('accepte les bornes de %s', (_case, ruleId, minimum, maximum) => {
    for (const minutes of [minimum, maximum]) {
      const values = { ...legalValues, [ruleId]: minutes };
      expect(defaults().redefine(values, NOW, MANAGER_ID).values[ruleId as keyof RuleValues]).toBe(
        minutes,
      );
    }
  });

  it('expose les règles réglables, chacune avec sa référence, et les règles verrouillées', () => {
    expect(ADJUSTABLE_RULES.map((rule) => rule.id)).toEqual([
      'REPOS_QUOTIDIEN_MIN',
      'DUREE_QUOTIDIENNE_MAX',
      'DUREE_HEBDOMADAIRE_MAX',
    ]);
    expect(ADJUSTABLE_RULES.every((rule) => rule.legalReference.startsWith('C. trav.'))).toBe(true);
    expect(LOCKED_RULE_IDS).toEqual([
      'HABILITATION_REQUISE',
      'UN_SEUL_SHIFT',
      'VOLUME_CONTRACTUEL',
      'INDISPONIBILITE',
    ]);
  });
});
