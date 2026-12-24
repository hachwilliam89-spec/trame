import type { Database } from '@trame/api/database';
import type { DemandDataEraser } from '@trame/api/demand/application';

/** À appeler dans une unité de travail : une purge interrompue ne laisse rien à moitié. */
export class PrismaDemandDataEraser implements DemandDataEraser {
  constructor(private readonly database: Database) {}

  async eraseAll(organizationId: string): Promise<void> {
    const { client } = this.database;
    const where = { organizationId };
    // Les besoins suivent leur semaine (ON DELETE CASCADE).
    await client.weeklyCoverage.deleteMany({ where });
  }
}
