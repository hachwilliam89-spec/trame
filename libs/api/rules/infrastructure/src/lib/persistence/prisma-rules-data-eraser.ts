import type { Database } from '@trame/api/database';
import type { RulesDataEraser } from '@trame/api/rules/application';

/** À appeler dans une unité de travail : une purge interrompue ne laisse rien à moitié. */
export class PrismaRulesDataEraser implements RulesDataEraser {
  constructor(private readonly database: Database) {}

  async eraseAll(organizationId: string): Promise<void> {
    const { client } = this.database;
    const where = { organizationId };
    await client.siteRuleParameters.deleteMany({ where });
  }
}
