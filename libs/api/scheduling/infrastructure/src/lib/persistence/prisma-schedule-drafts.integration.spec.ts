import { PrismaDatabase, PrismaService } from '@trame/api/database';
import { type TestDatabase, startTestDatabase } from '@trame/api/database/testing';
import { ScheduleDraftChangedError } from '@trame/api/scheduling/application';
import {
  abandonAdjustments,
  openDraft,
  recordAdjustment,
  type ScheduleDraft,
  type ScheduleGeneration,
  undoAdjustment,
} from '@trame/api/scheduling/domain';
import { IdempotencyKey } from '@trame/platform/idempotency';
import type { AdjustmentViolationV1 } from '@trame/shared/contracts';
import { PrismaScheduleDrafts } from './prisma-schedule-drafts';
import { PrismaScheduleGenerations } from './prisma-schedule-generations';
import { PrismaSchedulingDataEraser } from './prisma-scheduling-data-eraser';

const organizationId = '0190f0a0-0000-7000-8000-00000000000a';
const anotherOrganizationId = '0190f0a0-0000-7000-8000-00000000000b';
const CAMILLE = '0190f0a0-0000-7000-8000-000000000041';
const INES = '0190f0a0-0000-7000-8000-000000000043';
const now = Temporal.Instant.from('2026-11-17T10:00:00.123Z');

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
const giveToInes = {
  removed: [{ shiftId: 'lundi-matin', employeeId: CAMILLE }],
  added: [{ shiftId: 'lundi-matin', employeeId: INES }],
};
const removeInes = { removed: giveToInes.added, added: [] };
const hoursToComplete: AdjustmentViolationV1 = {
  ruleId: 'VOLUME_CONTRACTUEL',
  employeeId: CAMILLE,
  shiftIds: [],
  blocking: false,
  measure: { measuredMinutes: 1260, limitMinutes: 1680 },
  missingSkills: [],
};

describe('Enregistrement des brouillons (PostgreSQL)', () => {
  let database: TestDatabase;
  let prisma: PrismaService;
  let drafts: PrismaScheduleDrafts;

  beforeAll(async () => {
    database = await startTestDatabase();
    prisma = new PrismaService({ url: database.url });
    drafts = new PrismaScheduleDrafts(new PrismaDatabase(prisma));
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

  function adjustedOnce(): ScheduleDraft {
    return recordAdjustment(openDraft(generation), giveToInes, [hoursToComplete], now);
  }
  function find(owner = organizationId) {
    return drafts.find(owner, generation.id);
  }

  it('relit un brouillon à l’identique, ajustement annulé et heures à compléter compris', async () => {
    const once = adjustedOnce();
    const twice = recordAdjustment(once, removeInes, [], now);
    const undone = undoAdjustment(twice, now);

    await drafts.save(once);
    await drafts.save(twice);
    await drafts.save(undone);

    expect(await find()).toEqual(undone);
  });

  it('ne rend rien pour un planning jamais ajusté, ni à une autre organisation', async () => {
    expect(await find()).toBeUndefined();

    await drafts.save(adjustedOnce());

    expect(await find(anotherOrganizationId)).toBeUndefined();
  });

  it('BDD Planning modifié ailleurs : refuse une version dépassée, avec la version courante', async () => {
    const once = adjustedOnce();
    const undone = undoAdjustment(once, now);
    await drafts.save(once);
    await drafts.save(undone);

    const stale = recordAdjustment(once, removeInes, [], now);
    const conflict = await drafts.save(stale).catch((error: unknown) => error);

    expect(conflict).toBeInstanceOf(ScheduleDraftChangedError);
    expect((conflict as ScheduleDraftChangedError).currentVersion).toBe(2);
    expect(await find()).toEqual(undone);
  });

  it.each([
    ['la première version', openDraft(generation)],
    ['une version suivante', adjustedOnce()],
  ])('de deux écritures simultanées sur %s, une seule passe', async (_case, start) => {
    if (start.version > 0) {
      await drafts.save(start);
    }
    const first = recordAdjustment(start, giveToInes, [], now);
    const second = recordAdjustment(start, removeInes, [], now);

    const outcomes = await Promise.allSettled([drafts.save(first), drafts.save(second)]);

    const refusals = outcomes.filter((outcome) => outcome.status === 'rejected');
    expect(refusals).toHaveLength(1);
    expect(refusals[0]?.reason).toBeInstanceOf(ScheduleDraftChangedError);
    expect([first, second]).toContainEqual(await find());
  });

  it('ne revient pas à la version 1 après un abandon', async () => {
    const once = adjustedOnce();
    await drafts.save(once);
    await drafts.save(abandonAdjustments(once, now));

    await expect(drafts.save(once)).rejects.toThrow(ScheduleDraftChangedError);
  });

  it('la purge d’une organisation supprime ses brouillons', async () => {
    await drafts.save(adjustedOnce());

    await new PrismaSchedulingDataEraser(new PrismaDatabase(prisma)).eraseAll(organizationId);

    expect(await prisma.scheduleDraft.count()).toBe(0);
  });

  it('la migration refuse plus d’ajustements appliqués qu’enregistrés', async () => {
    await drafts.save(adjustedOnce());

    await expect(prisma.scheduleDraft.updateMany({ data: { appliedCount: 2 } })).rejects.toThrow();
  });
});
