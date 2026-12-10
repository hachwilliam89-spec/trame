import { RuleValueOutOfBoundsError, type RuleValues } from '@trame/api/rules/domain';
import { FixedClock } from '@trame/platform/clock';
import { InMemorySiteCatalog } from '../../testing/in-memory-site-catalog';
import { InMemorySiteRuleParametersRepository } from '../../testing/in-memory-site-rule-parameters.repository';
import { SiteNotFoundError } from '../errors';
import {
  DefineSiteRuleParameters,
  type DefineSiteRuleParametersCommand,
} from './define-site-rule-parameters';
import { GetSiteRuleParameters } from './get-site-rule-parameters';
import { RuleParametersChangedError } from './rule-parameters-changed.error';

const ORGANIZATION_A = '0190f0a0-0000-7000-8000-00000000000a';
const ORGANIZATION_B = '0190f0a0-0000-7000-8000-00000000000b';
const WAREHOUSE = '0190f0a0-0000-7000-8000-0000000000d1';
const MANAGER = '0190f0a0-0000-7000-8000-0000000000a2';
const NOW = Temporal.Instant.from('2026-12-10T10:00:00Z');

const legalValues: RuleValues = {
  REPOS_QUOTIDIEN_MIN: 660,
  DUREE_QUOTIDIENNE_MAX: 600,
  DUREE_HEBDOMADAIRE_MAX: 2880,
};

function setUp() {
  const catalog = new InMemorySiteCatalog();
  catalog.addSite(ORGANIZATION_A, WAREHOUSE);
  const repository = new InMemorySiteRuleParametersRepository();
  return {
    define: new DefineSiteRuleParameters(catalog, repository, new FixedClock(NOW)),
    get: new GetSiteRuleParameters(catalog, repository),
  };
}

function thirtyHourWeek(
  overrides: Partial<DefineSiteRuleParametersCommand> = {},
): DefineSiteRuleParametersCommand {
  return {
    organizationId: ORGANIZATION_A,
    siteId: WAREHOUSE,
    values: { ...legalValues, DUREE_HEBDOMADAIRE_MAX: 1800 },
    expectedRevision: 0,
    updatedBy: MANAGER,
    ...overrides,
  };
}

describe('paramètres des règles d’un site (US-094)', () => {
  it('BDD : un site sans paramètre rend les valeurs légales, à la révision 0', async () => {
    const { get } = setUp();

    const parameters = await get.execute({ organizationId: ORGANIZATION_A, siteId: WAREHOUSE });

    expect(parameters.values).toEqual(legalValues);
    expect(parameters.revision).toBe(0);
  });

  it('BDD : fixe la durée hebdomadaire à 30 h et la relit, datée et signée', async () => {
    const { define, get } = setUp();

    const defined = await define.execute(thirtyHourWeek());

    const reread = await get.execute({ organizationId: ORGANIZATION_A, siteId: WAREHOUSE });
    expect(reread).toBe(defined);
    expect(reread.values.DUREE_HEBDOMADAIRE_MAX).toBe(1800);
    expect(reread.revision).toBe(1);
    expect(reread.updatedAt?.equals(NOW)).toBe(true);
    expect(reread.updatedBy).toBe(MANAGER);
  });

  it('BDD : refuse une valeur plus permissive que la loi, sans rien enregistrer', async () => {
    const { define, get } = setUp();

    await expect(
      define.execute(thirtyHourWeek({ values: { ...legalValues, REPOS_QUOTIDIEN_MIN: 540 } })),
    ).rejects.toThrow(RuleValueOutOfBoundsError);
    const reread = await get.execute({ organizationId: ORGANIZATION_A, siteId: WAREHOUSE });
    expect(reread.revision).toBe(0);
  });

  it('BDD : refuse une révision dépassée, sans écraser la plus récente', async () => {
    const { define, get } = setUp();
    await define.execute(thirtyHourWeek());

    await expect(
      define.execute(thirtyHourWeek({ values: legalValues, expectedRevision: 0 })),
    ).rejects.toThrow(RuleParametersChangedError);
    const reread = await get.execute({ organizationId: ORGANIZATION_A, siteId: WAREHOUSE });
    expect(reread.values.DUREE_HEBDOMADAIRE_MAX).toBe(1800);
  });

  it('refuse une révision attendue que le site n’a jamais eue', async () => {
    const { define } = setUp();

    await expect(define.execute(thirtyHourWeek({ expectedRevision: 2 }))).rejects.toThrow(
      RuleParametersChangedError,
    );
  });

  it.each([
    ['absent', ORGANIZATION_A, '0190f0a0-0000-7000-8000-0000000000ff'],
    ['d’une autre organisation', ORGANIZATION_B, WAREHOUSE],
  ])(
    'BDD isolation : le site %s est introuvable, en lecture et en écriture',
    async (_case, organizationId, siteId) => {
      const { define, get } = setUp();

      await expect(get.execute({ organizationId, siteId })).rejects.toThrow(SiteNotFoundError);
      await expect(define.execute(thirtyHourWeek({ organizationId, siteId }))).rejects.toThrow(
        SiteNotFoundError,
      );
    },
  );
});
