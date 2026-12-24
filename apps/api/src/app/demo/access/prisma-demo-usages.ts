import { type Database, dateToInstant, instantToDate } from '@trame/api/database';
import { CountPendingGenerations } from '@trame/api/scheduling/application';
import { PrismaPendingGenerations } from '@trame/api/scheduling/infrastructure';
import type { IdGenerator } from '@trame/platform/ids';
import type { DemoLoad } from './demo-limits';
import {
  type DemoCapacity,
  type DemoUsageKind,
  type DemoUsages,
  unsettledSince,
} from './demo-usages';

export class PrismaDemoUsages implements DemoUsages {
  constructor(
    private readonly database: Database,
    private readonly ids: IdGenerator,
  ) {}

  async lockSession(sessionId: string): Promise<void> {
    await this.database.client
      .$queryRaw`SELECT id FROM demo.sessions WHERE id = ${sessionId}::uuid FOR UPDATE`;
  }

  async listSince(
    sessionId: string,
    kind: DemoUsageKind,
    since: Temporal.Instant,
  ): Promise<Temporal.Instant[]> {
    const usages = await this.database.client.demoUsage.findMany({
      where: { sessionId, kind, occurredAt: { gt: instantToDate(since) } },
      orderBy: { occurredAt: 'asc' },
    });
    return usages.map(({ occurredAt }) => dateToInstant(occurredAt));
  }

  async record(sessionId: string, kind: DemoUsageKind, at: Temporal.Instant): Promise<string> {
    const id = this.ids.next();
    await this.database.client.demoUsage.create({
      data: { id, sessionId, kind, occurredAt: instantToDate(at) },
    });
    return id;
  }

  async hasUnsettledGeneration(sessionId: string, since: Temporal.Instant): Promise<boolean> {
    const count = await this.database.client.demoUsage.count({
      where: {
        sessionId,
        kind: 'GENERATION',
        settledAt: null,
        occurredAt: { gt: instantToDate(since) },
      },
    });
    return count > 0;
  }

  async settle(usageId: string, at: Temporal.Instant): Promise<void> {
    await this.database.client.demoUsage.updateMany({
      where: { id: usageId },
      data: { settledAt: instantToDate(at) },
    });
  }

  async cancel(usageId: string): Promise<void> {
    await this.database.client.demoUsage.deleteMany({ where: { id: usageId } });
  }
}

export class PrismaDemoCapacity implements DemoCapacity {
  constructor(private readonly database: Database) {}

  async lockAndRead(now: Temporal.Instant): Promise<DemoLoad> {
    const { client } = this.database;
    await client.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('trame.demo.capacity', 0))`;
    const sessions = await client.demoSession.findMany({
      where: { expiresAt: { gt: instantToDate(now) } },
      select: { organizationId: true },
    });
    // Un calcul abandonné par une réinitialisation occupe encore le moteur.
    const retired = await client.demoRetiredOrganization.findMany({
      select: { organizationId: true },
    });
    const pending = new CountPendingGenerations(new PrismaPendingGenerations(this.database));
    const requested = await pending.execute(
      [...sessions, ...retired].map(({ organizationId }) => organizationId),
    );
    const admitted = await client.demoUsage.count({
      where: {
        kind: 'GENERATION',
        settledAt: null,
        occurredAt: { gt: instantToDate(unsettledSince(now)) },
      },
    });
    return { activeSessions: sessions.length, pendingGenerations: requested + admitted };
  }
}
