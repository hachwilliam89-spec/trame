import { type Database, instantToDate } from '@trame/api/database';
import type { RetiredOrganizations } from './retired-organizations';

export class PrismaRetiredOrganizations implements RetiredOrganizations {
  constructor(private readonly database: Database) {}

  async add(organizationId: string, purgeAfter: Temporal.Instant): Promise<void> {
    await this.database.client.demoRetiredOrganization.create({
      data: { organizationId, purgeAfter: instantToDate(purgeAfter) },
    });
  }
}
