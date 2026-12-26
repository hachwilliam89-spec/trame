import { PrismaDatabase, PrismaService } from '@trame/api/database';
import { type TestDatabase, startTestDatabase } from '@trame/api/database/testing';
import {
  type AdjustmentProposal,
  applied,
  outdated,
  type ScheduleGeneration,
} from '@trame/api/scheduling/domain';
import { IdempotencyKey } from '@trame/platform/idempotency';
import { PrismaAdjustmentProposals } from './prisma-adjustment-proposals';
import { PrismaScheduleGenerations } from './prisma-schedule-generations';
import { PrismaSchedulingDataEraser } from './prisma-scheduling-data-eraser';

const organizationId = '0190f0a0-0000-7000-8000-00000000000a';
const anotherOrganizationId = '0190f0a0-0000-7000-8000-00000000000b';
const CAMILLE = '0190f0a0-0000-7000-8000-000000000041';
const INES = '0190f0a0-0000-7000-8000-000000000043';
const now = Temporal.Instant.from('2026-11-17T10:00:00.123Z');
const MAX_PENDING = 2;

const generation: ScheduleGeneration = {
  id: '0190f0a0-0000-7000-8000-0000000000e1',
  organizationId,
  siteId: '0190f0a0-0000-7000-8000-0000000000d1',
  weekStartsOn: Temporal.PlainDate.from('2026-11-23'),
  status: 'QUEUED',
  problem: {
    weekStartsOn: '2026-11-23',
    timeZone: 'Europe/Paris',
    shifts: [],
    employees: [],
    rules: [{ id: 'UN_SEUL_SHIFT' }],
    objective: { mode: 'STANDARD' },
  },
  parameters: { timeLimitSeconds: 30, workers: 1, seed: 0 },
  excludedEmployees: [],
  absenceValuations: [],
  warnings: [],
  createdAt: now,
};
const withCamille = { shiftId: 'lundi-matin', employeeId: CAMILLE };

function proposalNumber(rank: number): AdjustmentProposal {
  return {
    id: `0190f0a0-0000-7000-8000-0000000001${String(rank).padStart(2, '0')}`,
    organizationId,
    siteId: generation.siteId,
    weekStartsOn: generation.weekStartsOn,
    generationId: generation.id,
    adjustment: { removed: [withCamille], added: [{ ...withCamille, employeeId: INES }] },
    startingAssignments: [withCamille],
    status: 'PENDING',
    createdAt: now.add({ minutes: rank }),
    closedAt: undefined,
  };
}

describe('Enregistrement des propositions (PostgreSQL)', () => {
  const first = proposalNumber(1);
  const second = proposalNumber(2);
  const third = proposalNumber(3);
  let database: TestDatabase;
  let prisma: PrismaService;
  let proposals: PrismaAdjustmentProposals;

  beforeAll(async () => {
    database = await startTestDatabase();
    prisma = new PrismaService({ url: database.url });
    proposals = new PrismaAdjustmentProposals(new PrismaDatabase(prisma));
  });
  beforeEach(async () => {
    await prisma.outboxMessage.deleteMany();
    await prisma.scheduleGeneration.deleteMany();
    await new PrismaScheduleGenerations(new PrismaDatabase(prisma)).register({
      generation,
      key: IdempotencyKey.of('request-1'),
      message: {
        id: '0190f0a0-0000-7000-8000-0000000000f1',
        organizationId,
        type: 'scheduling.schedule-requested.v1',
        occurredAt: now.toString(),
        payload: {
          generationId: generation.id,
          problem: generation.problem,
          parameters: generation.parameters,
        },
      },
    });
  });
  afterAll(async () => {
    await prisma?.$disconnect();
    await database?.stop();
  });

  it('relit une proposition telle qu’elle a été ajoutée', async () => {
    await proposals.add(first, MAX_PENDING);

    expect(await proposals.find(organizationId, first.id)).toEqual(first);
  });

  it('range les propositions ouvertes par ancienneté, et les récentes à l’envers', async () => {
    await proposals.add(first, MAX_PENDING);
    await proposals.add(second, MAX_PENDING);
    await proposals.save(applied(first, now));

    expect(await proposals.listOpen(first)).toEqual([second]);
    expect(await proposals.listRecent(first, 10)).toEqual([second, applied(first, now)]);
    expect(await proposals.listRecent(first, 1)).toEqual([second]);
    expect(await proposals.add(third, MAX_PENDING)).toBe(true);
  });

  it('ne prend jamais plus de places que la limite, même en même temps', async () => {
    const added = await Promise.all(
      [first, second, third].map((proposal) => proposals.add(proposal, MAX_PENDING)),
    );

    expect(added.filter(Boolean)).toHaveLength(MAX_PENDING);
    expect(await proposals.listOpen(first)).toHaveLength(MAX_PENDING);
  });

  it('une décision ne se remplace pas', async () => {
    await proposals.add(first, MAX_PENDING);
    await proposals.save(applied(first, now));

    await proposals.save(outdated(first));

    expect((await proposals.find(organizationId, first.id))?.status).toBe('APPLIED');
  });

  it('sépare les organisations', async () => {
    await proposals.add(first, MAX_PENDING);
    const elsewhere = { ...first, organizationId: anotherOrganizationId };

    await proposals.save(applied(elsewhere, now));

    expect(await proposals.find(anotherOrganizationId, first.id)).toBeUndefined();
    expect(await proposals.listOpen(elsewhere)).toEqual([]);
    expect(await proposals.listRecent(elsewhere, 10)).toEqual([]);
    expect(await proposals.listOpen(first)).toEqual([first]);
  });

  it('disparaît avec les données de son organisation', async () => {
    await proposals.add(first, MAX_PENDING);

    await new PrismaSchedulingDataEraser(new PrismaDatabase(prisma)).eraseAll(organizationId);

    expect(await prisma.adjustmentProposal.count()).toBe(0);
  });
});
