import type { PrismaService } from '@trame/api/database';
import { FixedClock } from '@trame/platform/clock';
import { type DemoSessionV1, problemTypes } from '@trame/shared/contracts';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { DEMO_TEST_ORIGIN, DemoTestApp, type Visitor } from '../../../testing/demo-app';
import { LoadDemoWarehouse } from '../load-demo-warehouse';
import { PrismaDemoUnitOfWork } from '../prisma-demo-unit-of-work';
import { UuidV7Generator } from '@trame/platform/ids';
import { PurgeDemos } from './purge-demos';

const START = '2026-12-24T10:00:00Z';
const ORDINARY_ORGANIZATION = '0190f0a0-0000-7000-8000-0000000000f1';

describe('quotas, réinitialisation et purge de la démonstration (US-021)', () => {
  const clock = new FixedClock(START);
  let demo: DemoTestApp;
  let prisma: PrismaService;

  beforeAll(async () => {
    demo = await DemoTestApp.start(clock, {
      DEMO_GENERATIONS_PER_HOUR: '2',
      DEMO_WRITES_PER_HOUR: '3',
      DEMO_RESETS_PER_HOUR: '2',
      DEMO_MAX_ACTIVE_SESSIONS: '3',
      DEMO_MAX_PENDING_GENERATIONS: '3',
    });
    prisma = demo.prisma;
  }, 120_000);

  // Chaque test part d'une base sans démonstration, à la même heure.
  beforeEach(async () => {
    clock.set(START);
    await prisma.demoSession.updateMany({
      data: { createdAt: new Date(0), expiresAt: new Date(1) },
    });
    await prisma.demoRetiredOrganization.updateMany({ data: { purgeAfter: new Date(1) } });
    await purge();
    expect(await prisma.demoSession.count()).toBe(0);
  });

  afterAll(async () => {
    await demo?.stop();
  });

  const purge = () => demo.app.get(PurgeDemos).execute();

  function post(path: string, visitor: Visitor, key: string = randomUUID()) {
    return request(demo.app.getHttpServer())
      .post(`/api/v1${path}`)
      .set({ cookie: visitor.cookie, origin: DEMO_TEST_ORIGIN, 'idempotency-key': key });
  }

  function generate({ cookie, session }: Visitor, key?: string) {
    const { siteId, weekStartsOn } = session;
    return post('/schedule-generations', { cookie, session }, key).send({ siteId, weekStartsOn });
  }

  function reset(visitor: Visitor, key?: string) {
    return post('/demo/session/reset', visitor, key);
  }

  function deleteUnknownAbsence(visitor: Visitor) {
    return request(demo.app.getHttpServer())
      .delete(`/api/v1/employees/${randomUUID()}/absences/${randomUUID()}`)
      .set({ cookie: visitor.cookie, origin: DEMO_TEST_ORIGIN });
  }

  /** Le moteur a terminé tous les calculs demandés. */
  async function finishGenerations(): Promise<void> {
    await prisma.scheduleGeneration.updateMany({
      where: { finishedAt: null },
      data: { status: 'FAILED', failure: 'PROCESSING_FAILED', finishedAt: new Date(START) },
    });
  }

  async function organizationOf({ session }: Visitor): Promise<string> {
    const site = await prisma.site.findUniqueOrThrow({ where: { id: session.siteId } });
    return site.organizationId;
  }

  /** Toutes les tables métier qui portent une organisation, y compris celles ajoutées plus tard. */
  async function tablesHolding(organizationId: string): Promise<string[]> {
    const tables = await prisma.$queryRaw<{ name: string }[]>`
      SELECT format('%I.%I', table_schema, table_name) AS name
      FROM information_schema.columns
      WHERE column_name = 'organization_id' AND table_schema <> 'demo'
      ORDER BY name
    `;
    const holding: string[] = [];
    for (const { name } of tables) {
      const rows = await prisma.$queryRawUnsafe<unknown[]>(
        `SELECT 1 FROM ${name} WHERE organization_id = $1::uuid LIMIT 1`,
        organizationId,
      );
      if (rows.length > 0) {
        holding.push(name);
      }
    }
    return holding;
  }

  describe('Générations concurrentes et quotas', () => {
    it('refuse un second calcul tant que le planning initial est en cours', async () => {
      const visitor = await demo.newVisitor();

      const refused = await generate(visitor).expect(429);

      expect(refused.headers['content-type']).toMatch(/^application\/problem\+json/);
      expect(refused.headers['retry-after']).toBe('10');
      expect(refused.body).toMatchObject({ type: problemTypes.demoGenerationInProgress });
    });

    it('n’accepte qu’un calcul parmi des demandes simultanées, sans tâche en trop', async () => {
      const visitor = await demo.newVisitor();
      await finishGenerations();

      const responses = await Promise.all([1, 2, 3, 4].map(() => generate(visitor)));

      expect(responses.map(({ status }) => status).sort()).toEqual([202, 429, 429, 429]);
      const { siteId } = visitor.session;
      expect(await prisma.scheduleGeneration.count({ where: { siteId } })).toBe(2);
    });

    it('compte les calculs par heure, sans le planning initial, et annonce le délai', async () => {
      const visitor = await demo.newVisitor();
      await finishGenerations();
      await generate(visitor).expect(202);
      await finishGenerations();
      clock.advance({ minutes: 20 });
      await generate(visitor).expect(202);
      await finishGenerations();

      const refused = await generate(visitor).expect(429);
      expect(refused.body).toMatchObject({ type: problemTypes.demoQuotaExceeded });
      expect(refused.headers['retry-after']).toBe(String(40 * 60));

      clock.advance({ minutes: 40 });
      await generate(visitor).expect(202);
    });

    it('rend sa génération à une demande répétée, sans consommer de quota', async () => {
      const visitor = await demo.newVisitor();
      await finishGenerations();
      const key = randomUUID();

      const first = await generate(visitor, key).expect(202);
      const repeated = await generate(visitor, key).expect(202);

      expect((repeated.body as { id: string }).id).toBe((first.body as { id: string }).id);
      expect(await prisma.demoUsage.count({ where: { kind: 'GENERATION' } })).toBe(1);
    });

    it('ne décompte pas une demande de calcul refusée par sa validation', async () => {
      const visitor = await demo.newVisitor();
      await finishGenerations();

      await post('/schedule-generations', visitor).send({}).expect(400);

      expect(await prisma.demoUsage.count()).toBe(0);
    });

    it('limite les écritures du scénario, même simultanées', async () => {
      const visitor = await demo.newVisitor();

      const responses = await Promise.all([1, 2, 3, 4, 5].map(() => deleteUnknownAbsence(visitor)));

      expect(responses.map(({ status }) => status).sort()).toEqual([404, 404, 404, 429, 429]);
      await demo.read('/sites', visitor.cookie).expect(200);
    });

    it('ne partage pas les quotas entre visiteurs', async () => {
      const first = await demo.newVisitor();
      const second = await demo.newVisitor();
      for (let count = 0; count < 3; count += 1) {
        await deleteUnknownAbsence(first).expect(404);
      }

      await deleteUnknownAbsence(first).expect(429);
      await deleteUnknownAbsence(second).expect(404);
    });
  });

  describe('Capacité atteinte', () => {
    it('refuse l’entrée au-delà des démonstrations actives, sans créer d’organisation', async () => {
      const entries = await Promise.all(
        [1, 2, 3, 4, 5].map(async () => {
          const response = await demo.enter();
          await finishGenerations();
          return response;
        }),
      );

      expect(entries.map(({ status }) => status).sort()).toEqual([200, 200, 200, 503, 503]);
      const refused = entries.find(({ status }) => status === 503);
      expect(refused?.body).toMatchObject({ type: problemTypes.demoCapacityReached });
      expect(refused?.headers['retry-after']).toMatch(/^\d+$/);
      expect(await prisma.site.count({ where: { code: 'DEMO' } })).toBe(3);
    });

    it('refuse un calcul quand la file commune est pleine', async () => {
      const visitor = await demo.newVisitor();
      await finishGenerations();
      await demo.newVisitor();
      await demo.newVisitor();
      await prisma.demoSession.count();
      const other = await prisma.scheduleGeneration.findFirstOrThrow({
        where: { finishedAt: null },
      });
      await prisma.scheduleGeneration.create({
        data: {
          ...other,
          id: randomUUID(),
          idempotencyKey: 'troisieme-en-attente',
          problem: other.problem ?? {},
          parameters: other.parameters ?? {},
          excludedEmployees: other.excludedEmployees ?? [],
          absenceValuations: other.absenceValuations ?? [],
          warnings: other.warnings ?? [],
          outcome: undefined,
        },
      });

      const refused = await generate(visitor).expect(503);

      expect(refused.body).toMatchObject({ type: problemTypes.demoCapacityReached });
    });
  });

  describe('Revenir au scénario initial', () => {
    it('donne un entrepôt neuf sous la même session, sans prolonger la démonstration', async () => {
      const visitor = await demo.newVisitor();
      clock.advance({ hours: 1 });

      const response = await reset(visitor).expect(200);
      const renewed = response.body as DemoSessionV1;

      expect(renewed.siteId).not.toBe(visitor.session.siteId);
      expect(renewed.expiresAt).toBe(visitor.session.expiresAt);
      await demo.read(`/sites/${visitor.session.siteId}`, visitor.cookie).expect(404);
      await demo.read(`/sites/${renewed.siteId}`, visitor.cookie).expect(200);
      const generations = await prisma.scheduleGeneration.count({
        where: { siteId: renewed.siteId },
      });
      expect(generations).toBe(1);
    });

    it('conserve les quotas consommés', async () => {
      const visitor = await demo.newVisitor();
      for (let count = 0; count < 2; count += 1) {
        await finishGenerations();
        await generate(visitor).expect(202);
      }
      await finishGenerations();

      const { body } = await reset(visitor).expect(200);
      await finishGenerations();

      const renewed = { cookie: visitor.cookie, session: body as DemoSessionV1 };
      const refused = await generate(renewed).expect(429);
      expect(refused.body).toMatchObject({ type: problemTypes.demoQuotaExceeded });
    });

    it('ne recommence pas une demande répétée, et limite les réinitialisations', async () => {
      const visitor = await demo.newVisitor();
      const key = randomUUID();

      const [first, repeated] = await Promise.all([reset(visitor, key), reset(visitor, key)]);
      expect([first.status, repeated.status]).toEqual([200, 200]);
      expect(repeated.body).toEqual(first.body);

      await finishGenerations();
      await reset(visitor).expect(200);
      await finishGenerations();
      await reset(visitor).expect(429);
    });

    it('garde le scénario actuel quand la nouvelle préparation échoue', async () => {
      const visitor = await demo.newVisitor();
      const organizationId = await organizationOf(visitor);
      const sites = await prisma.site.count();
      await prisma.$executeRaw`ALTER TABLE demo.retired_organizations RENAME TO retirees_absente`;

      const failed = await reset(visitor);
      await prisma.$executeRaw`ALTER TABLE demo.retirees_absente RENAME TO retired_organizations`;

      expect(failed.status).toBe(500);
      await demo.read(`/sites/${visitor.session.siteId}`, visitor.cookie).expect(200);
      expect(await prisma.site.count()).toBe(sites);
      expect(await prisma.demoRetiredOrganization.count({ where: { organizationId } })).toBe(0);
      await reset(visitor).expect(200);
    });

    it('efface l’ancien entrepôt après cinq minutes, et garde le nouveau', async () => {
      const visitor = await demo.newVisitor();
      const former = await organizationOf(visitor);
      const { body } = await reset(visitor).expect(200);
      const current = await organizationOf({ ...visitor, session: body as DemoSessionV1 });

      await purge();
      expect(await tablesHolding(former)).not.toEqual([]);
      clock.advance({ minutes: 5 });
      await purge();

      expect(await tablesHolding(former)).toEqual([]);
      expect(await tablesHolding(current)).not.toEqual([]);
    });
  });

  describe('Expiration et purge', () => {
    it('efface toute donnée d’une démonstration expirée, et rien d’une organisation ordinaire', async () => {
      const unitOfWork = new PrismaDemoUnitOfWork(prisma, clock, new UuidV7Generator(clock));
      if ((await prisma.site.count({ where: { organizationId: ORDINARY_ORGANIZATION } })) === 0) {
        await new LoadDemoWarehouse(unitOfWork, clock).execute(ORDINARY_ORGANIZATION);
      }
      const ordinary = await tablesHolding(ORDINARY_ORGANIZATION);
      const visitor = await demo.newVisitor();
      const expired = await organizationOf(visitor);
      expect((await tablesHolding(expired)).length).toBeGreaterThan(ordinary.length);

      clock.advance({ hours: 24, minutes: 5 });
      await expect(purge()).resolves.toEqual({ purged: 1, failed: 0 });

      expect(await tablesHolding(expired)).toEqual([]);
      expect(await prisma.demoSession.count()).toBe(0);
      expect(await prisma.demoUsage.count()).toBe(0);
      expect(await tablesHolding(ORDINARY_ORGANIZATION)).toEqual(ordinary);
      await demo.read('/sites', visitor.cookie).expect(401);
    });

    it('ne purge pas une démonstration encore ouverte', async () => {
      const visitor = await demo.newVisitor();
      clock.advance({ hours: 23, minutes: 59 });

      await expect(purge()).resolves.toEqual({ purged: 0, failed: 0 });

      await demo.read('/sites', visitor.cookie).expect(200);
    });

    it('deux purges simultanées se partagent le travail sans erreur', async () => {
      await demo.newVisitor();
      await demo.newVisitor();
      clock.advance({ hours: 25 });

      const [first, second] = await Promise.all([purge(), purge()]);

      expect(first.purged + second.purged).toBe(2);
      expect(first.failed + second.failed).toBe(0);
    });
  });
});
