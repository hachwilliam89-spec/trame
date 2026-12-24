import { PrismaService } from '@trame/api/database';
import { type TestDatabase, startTestDatabase } from '@trame/api/database/testing';
import { FixedClock } from '@trame/platform/clock';
import { UuidV7Generator } from '@trame/platform/ids';
import type { DemoPreparationSteps } from './demo-planning-steps';
import { NO_DEMO_ROWS, countDemoRows } from './demo-rows';
import { type DemoUnitOfWork, LoadDemoWarehouse } from './load-demo-warehouse';
import { PrepareDemo } from './prepare-demo';
import { PrismaDemoUnitOfWork } from './prisma-demo-unit-of-work';

const ORGANIZATION_A = '0190f0a0-0000-7000-8000-0000000000c1';
const ORGANIZATION_FAILING = '0190f0a0-0000-7000-8000-0000000000c3';
const ORGANIZATION_RACED = '0190f0a0-0000-7000-8000-0000000000c4';
const ORGANIZATION_LOADED = '0190f0a0-0000-7000-8000-0000000000c5';

/** Panne juste avant la validation : l'entrepôt, la génération et son message sont déjà écrits. */
class FailingBeforeCommit implements DemoUnitOfWork<DemoPreparationSteps> {
  constructor(private readonly unitOfWork: DemoUnitOfWork<DemoPreparationSteps>) {}

  run<Result>(
    organizationId: string,
    work: (steps: DemoPreparationSteps) => Promise<Result>,
  ): Promise<Result> {
    return this.unitOfWork.run(organizationId, async (steps) => {
      await work(steps);
      throw new Error('Panne avant la validation');
    });
  }
}

describe('préparation de la démonstration sur PostgreSQL (US-021)', () => {
  let database: TestDatabase;
  let prisma: PrismaService;
  // Mardi 17 novembre 2026 à Paris : la semaine de démonstration commence le lundi 23.
  const clock = new FixedClock('2026-11-17T08:00:00Z');

  beforeAll(async () => {
    database = await startTestDatabase();
    prisma = new PrismaService({ url: database.url });
  }, 120_000);

  afterAll(async () => {
    await prisma?.$disconnect();
    await database?.stop();
  });

  function unitOfWork(): PrismaDemoUnitOfWork {
    return new PrismaDemoUnitOfWork(prisma, clock, new UuidV7Generator(clock));
  }

  function prepareDemo(): PrepareDemo {
    return new PrepareDemo(unitOfWork(), clock);
  }

  async function planningRequestsOf(organizationId: string) {
    const generations = await prisma.scheduleGeneration.findMany({ where: { organizationId } });
    const messages = await prisma.outboxMessage.findMany({ where: { organizationId } });
    return { generations, messages };
  }

  it('enregistre ensemble l’entrepôt, la génération et son message d’outbox', async () => {
    const prepared = await prepareDemo().execute(ORGANIZATION_A);

    const { generations, messages } = await planningRequestsOf(ORGANIZATION_A);
    expect((await countDemoRows(prisma, ORGANIZATION_A)).employees).toBe(12);
    expect(generations).toMatchObject([
      { id: prepared.generationId, siteId: prepared.siteId, status: 'QUEUED' },
    ]);
    expect(messages).toMatchObject([
      {
        type: 'scheduling.schedule-requested.v1',
        body: { payload: { generationId: prepared.generationId } },
      },
    ]);
  });

  it('ne laisse ni entrepôt, ni génération, ni message quand une panne précède la validation', async () => {
    const failing = new PrepareDemo(new FailingBeforeCommit(unitOfWork()), clock);

    await expect(failing.execute(ORGANIZATION_FAILING)).rejects.toThrow('Panne avant');

    expect(await countDemoRows(prisma, ORGANIZATION_FAILING)).toEqual(NO_DEMO_ROWS);
    expect(await planningRequestsOf(ORGANIZATION_FAILING)).toEqual({
      generations: [],
      messages: [],
    });
  });

  it('deux demandes simultanées puis une répétition rendent le même entrepôt et le même calcul', async () => {
    const [first, second] = await Promise.all([
      prepareDemo().execute(ORGANIZATION_RACED),
      prepareDemo().execute(ORGANIZATION_RACED),
    ]);
    const repeated = await prepareDemo().execute(ORGANIZATION_RACED);

    expect(second).toEqual(first);
    expect(repeated).toEqual(first);
    const { generations, messages } = await planningRequestsOf(ORGANIZATION_RACED);
    expect(generations).toHaveLength(1);
    expect(messages).toHaveLength(1);
    expect((await countDemoRows(prisma, ORGANIZATION_RACED)).sites).toBe(1);
  });

  it('refuse une organisation déjà chargée sans planning initial, sans rien modifier', async () => {
    await new LoadDemoWarehouse(unitOfWork(), clock).execute(ORGANIZATION_LOADED);
    const before = await countDemoRows(prisma, ORGANIZATION_LOADED);

    await expect(prepareDemo().execute(ORGANIZATION_LOADED)).rejects.toThrow('déjà un site');

    expect(await countDemoRows(prisma, ORGANIZATION_LOADED)).toEqual(before);
    expect((await planningRequestsOf(ORGANIZATION_LOADED)).generations).toEqual([]);
  });
});
