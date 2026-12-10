import { PrismaDatabase, PrismaService } from '@trame/api/database';
import { type TestDatabase, startTestDatabase } from '@trame/api/database/testing';
import { RuleParametersChangedError } from '@trame/api/rules/application';
import { SiteRuleParameters } from '@trame/api/rules/domain';
import { PrismaSiteRuleParametersRepository } from './prisma-site-rule-parameters.repository';

const ORGANIZATION_A = '0190f0a0-0000-7000-8000-00000000000a';
const ORGANIZATION_B = '0190f0a0-0000-7000-8000-00000000000b';
const WAREHOUSE = '0190f0a0-0000-7000-8000-0000000000d1';
const MANAGER = '0190f0a0-0000-7000-8000-0000000000a2';
const ADMIN = '0190f0a0-0000-7000-8000-0000000000a1';
const FIRST_DEFINITION = Temporal.Instant.from('2026-12-10T10:00:00Z');
const SECOND_DEFINITION = Temporal.Instant.from('2026-12-10T11:00:00Z');
const legalValues = {
  REPOS_QUOTIDIEN_MIN: 660,
  DUREE_QUOTIDIENNE_MAX: 600,
  DUREE_HEBDOMADAIRE_MAX: 2880,
};

function firstDefinition(weeklyMinutes: number, updatedBy = MANAGER): SiteRuleParameters {
  return SiteRuleParameters.legalDefaults(ORGANIZATION_A, WAREHOUSE).redefine(
    { ...legalValues, DUREE_HEBDOMADAIRE_MAX: weeklyMinutes },
    FIRST_DEFINITION,
    updatedBy,
  );
}

describe('paramètres des règles sur PostgreSQL (US-094)', () => {
  let database: TestDatabase;
  let prisma: PrismaService;
  let parameters: PrismaSiteRuleParametersRepository;

  beforeAll(async () => {
    database = await startTestDatabase();
    prisma = new PrismaService({ url: database.url });
    parameters = new PrismaSiteRuleParametersRepository(new PrismaDatabase(prisma));
  }, 120_000);

  beforeEach(async () => {
    // Cette base est propre au fichier ; les autres suites ont leur propre base migrée.
    await prisma.siteRuleParameters.deleteMany();
  });

  afterAll(async () => {
    await prisma?.$disconnect();
    await database?.stop();
  });

  it('enregistre une première définition et la relit, avec son auteur et son instant', async () => {
    await parameters.save(firstDefinition(1800));

    const read = await parameters.find(ORGANIZATION_A, WAREHOUSE);

    expect(read?.values).toEqual({ ...legalValues, DUREE_HEBDOMADAIRE_MAX: 1800 });
    expect(read?.revision).toBe(1);
    expect(read?.updatedAt?.equals(FIRST_DEFINITION)).toBe(true);
    expect(read?.updatedBy).toBe(MANAGER);
  });

  it('remplace les valeurs depuis la révision lue', async () => {
    await parameters.save(firstDefinition(1800));
    const stored = await parameters.find(ORGANIZATION_A, WAREHOUSE);
    if (stored === undefined) {
      throw new Error('La première définition devrait être enregistrée.');
    }

    await parameters.save(
      stored.redefine({ ...legalValues, REPOS_QUOTIDIEN_MIN: 720 }, SECOND_DEFINITION, ADMIN),
    );

    const read = await parameters.find(ORGANIZATION_A, WAREHOUSE);
    expect(read?.values).toEqual({ ...legalValues, REPOS_QUOTIDIEN_MIN: 720 });
    expect(read?.revision).toBe(2);
    expect(read?.updatedBy).toBe(ADMIN);
  });

  it("ne rend rien pour une autre organisation : l'identifiant du site ne suffit pas", async () => {
    await parameters.save(firstDefinition(1800));

    expect(await parameters.find(ORGANIZATION_B, WAREHOUSE)).toBeUndefined();
  });

  it('de deux premières définitions simultanées, une seule est enregistrée', async () => {
    const results = await Promise.allSettled([
      parameters.save(firstDefinition(1800, MANAGER)),
      parameters.save(firstDefinition(2400, ADMIN)),
    ]);

    const rejected = results.filter((result) => result.status === 'rejected');
    expect(rejected).toHaveLength(1);
    expect(rejected[0]?.reason).toBeInstanceOf(RuleParametersChangedError);
    expect((await parameters.find(ORGANIZATION_A, WAREHOUSE))?.revision).toBe(1);
  });

  it('refuse une écriture fondée sur une révision dépassée, sans rien écraser', async () => {
    await parameters.save(firstDefinition(1800));
    const stored = await parameters.find(ORGANIZATION_A, WAREHOUSE);
    if (stored === undefined) {
      throw new Error('La première définition devrait être enregistrée.');
    }
    await parameters.save(stored.redefine(legalValues, SECOND_DEFINITION, ADMIN));

    const stale = stored.redefine(
      { ...legalValues, DUREE_QUOTIDIENNE_MAX: 480 },
      SECOND_DEFINITION,
      MANAGER,
    );

    await expect(parameters.save(stale)).rejects.toBeInstanceOf(RuleParametersChangedError);
    expect((await parameters.find(ORGANIZATION_A, WAREHOUSE))?.values).toEqual(legalValues);
  });

  it('la base refuse une valeur plus permissive que la loi, même écrite hors du domaine', async () => {
    const insertAboveLegalWeek = prisma.$executeRaw`
      INSERT INTO rules.site_rule_parameters (
        organization_id, site_id, minimum_daily_rest_minutes, maximum_daily_minutes,
        maximum_weekly_minutes, revision, updated_at, updated_by
      )
      VALUES (
        ${ORGANIZATION_A}::uuid, ${WAREHOUSE}::uuid, 660, 600, 2881, 1, now(), ${MANAGER}::uuid
      )
    `;

    await expect(insertAboveLegalWeek).rejects.toThrow(/site_rule_parameters_legal_maximum_weekly/);
  });
});
