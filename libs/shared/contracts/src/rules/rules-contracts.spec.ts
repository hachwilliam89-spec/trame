import { z } from 'zod';
import { defineSiteRuleParametersRequestV1, siteRuleParametersV1 } from './site-rule-parameters.v1';

const exchangedSchemas = { siteRuleParametersV1, defineSiteRuleParametersRequestV1 };

const values = {
  REPOS_QUOTIDIEN_MIN: 660,
  DUREE_QUOTIDIENNE_MAX: 600,
  DUREE_HEBDOMADAIRE_MAX: 1800,
};

describe('contrats du contexte rules', () => {
  it('exporte chaque schéma échangé en JSON Schema (ADR-0018)', () => {
    for (const schema of Object.values(exchangedSchemas)) {
      expect(() => z.toJSONSchema(schema, { io: 'input', target: 'draft-2020-12' })).not.toThrow();
    }
  });

  it('accepte des paramètres définis ou aux valeurs légales', () => {
    const rule = {
      id: 'DUREE_HEBDOMADAIRE_MAX',
      label: 'Durée hebdomadaire maximale',
      minutes: 1800,
      minimumMinutes: 1680,
      maximumMinutes: 2880,
      legalLimitMinutes: 2880,
      legalLimitKind: 'MAXIMUM',
      legalReference: 'C. trav. art. L3121-20',
    };
    const defined = {
      siteId: '0190f0a0-0000-7000-8000-0000000000d1',
      rules: [rule],
      lockedRules: ['HABILITATION_REQUISE'],
      revision: 1,
      updatedAt: '2026-12-10T10:00:00Z',
    };

    expect(siteRuleParametersV1.safeParse(defined).success).toBe(true);
    expect(
      siteRuleParametersV1.safeParse({ ...defined, revision: 0, updatedAt: null }).success,
    ).toBe(true);
  });

  it('BDD (US-094) : la définition exige les trois valeurs et la révision lue', () => {
    expect(
      defineSiteRuleParametersRequestV1.safeParse({ expectedRevision: 0, values }).success,
    ).toBe(true);
    expect(defineSiteRuleParametersRequestV1.safeParse({ values }).success).toBe(false);
    expect(
      defineSiteRuleParametersRequestV1.safeParse({
        expectedRevision: 0,
        values: { REPOS_QUOTIDIEN_MIN: 660 },
      }).success,
    ).toBe(false);
  });

  it('BDD (US-094) : refuse une valeur pour une règle verrouillée ou inconnue', () => {
    expect(
      defineSiteRuleParametersRequestV1.safeParse({
        expectedRevision: 0,
        values: { ...values, UN_SEUL_SHIFT: 1 },
      }).success,
    ).toBe(false);
  });
});
