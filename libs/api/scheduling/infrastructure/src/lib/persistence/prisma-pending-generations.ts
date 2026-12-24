import type { Database } from '@trame/api/database';
import type { PendingGenerations } from '@trame/api/scheduling/application';

export class PrismaPendingGenerations implements PendingGenerations {
  constructor(private readonly database: Database) {}

  countOf(organizationIds: readonly string[]): Promise<number> {
    return this.database.client.scheduleGeneration.count({
      where: { organizationId: { in: [...organizationIds] }, finishedAt: null },
    });
  }
}
