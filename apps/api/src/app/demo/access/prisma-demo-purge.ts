import {
  type Database,
  type PrismaService,
  dateToInstant,
  instantToDate,
  runAtomically,
} from '@trame/api/database';
import { PurgeDemandData } from '@trame/api/demand/application';
import { PrismaDemandDataEraser } from '@trame/api/demand/infrastructure';
import { PurgeOrganizationData } from '@trame/api/organization/application';
import { PrismaOrganizationDataEraser } from '@trame/api/organization/infrastructure';
import { PurgeRulesData } from '@trame/api/rules/application';
import { PrismaRulesDataEraser } from '@trame/api/rules/infrastructure';
import { PurgeSchedulingData } from '@trame/api/scheduling/application';
import { PrismaSchedulingDataEraser } from '@trame/api/scheduling/infrastructure';
import { PurgeStaffData } from '@trame/api/staff/application';
import { PrismaStaffDataEraser } from '@trame/api/staff/infrastructure';
import type { DemoPurge } from './purge-demos';
import { purgeDateOf } from './retired-organizations';

const PURGE_TIMEOUT_MS = 30_000;

export class PrismaDemoPurge implements DemoPurge {
  constructor(private readonly prisma: PrismaService) {}

  async retireExpiredSessions(now: Temporal.Instant): Promise<void> {
    const expired = await this.prisma.demoSession.findMany({
      where: { expiresAt: { lte: instantToDate(now) } },
    });
    for (const { id, organizationId, expiresAt } of expired) {
      const purgeAfter = instantToDate(purgeDateOf(dateToInstant(expiresAt)));
      await this.prisma.$transaction([
        this.prisma.demoRetiredOrganization.createMany({
          data: { organizationId, purgeAfter },
          skipDuplicates: true,
        }),
        this.prisma.demoSession.deleteMany({ where: { id } }),
      ]);
    }
  }

  async forgetExpiredAuthorizations(now: Temporal.Instant): Promise<void> {
    await this.prisma.demoAssistantAuthorization.deleteMany({
      where: { expiresAt: { lte: instantToDate(now) } },
    });
  }

  async listDue(now: Temporal.Instant): Promise<string[]> {
    const due = await this.prisma.demoRetiredOrganization.findMany({
      where: { purgeAfter: { lte: instantToDate(now) } },
      orderBy: { purgeAfter: 'asc' },
    });
    return due.map(({ organizationId }) => organizationId);
  }

  purge(organizationId: string): Promise<boolean> {
    return runAtomically(this.prisma, { timeoutMs: PURGE_TIMEOUT_MS }, async (database) => {
      if (!(await claim(database, organizationId))) {
        return false;
      }
      // Chaque contexte efface ses propres données (ADR-0022).
      await new PurgeSchedulingData(new PrismaSchedulingDataEraser(database)).execute(
        organizationId,
      );
      await new PurgeRulesData(new PrismaRulesDataEraser(database)).execute(organizationId);
      await new PurgeDemandData(new PrismaDemandDataEraser(database)).execute(organizationId);
      await new PurgeStaffData(new PrismaStaffDataEraser(database)).execute(organizationId);
      await new PurgeOrganizationData(new PrismaOrganizationDataEraser(database)).execute(
        organizationId,
      );
      await database.client.demoRetiredOrganization.delete({ where: { organizationId } });
      return true;
    });
  }
}

/** Une organisation absente de la table des abandonnées n'est jamais purgée. */
async function claim(database: Database, organizationId: string): Promise<boolean> {
  const claimed = await database.client.$queryRaw<unknown[]>`
    SELECT organization_id FROM demo.retired_organizations
    WHERE organization_id = ${organizationId}::uuid
    FOR UPDATE SKIP LOCKED
  `;
  return claimed.length === 1;
}
