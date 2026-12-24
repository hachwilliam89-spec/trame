import type { Database } from '@trame/api/database';
import type { OrganizationDataEraser } from '@trame/api/organization/application';

/** À appeler dans une unité de travail : une purge interrompue ne laisse rien à moitié. */
export class PrismaOrganizationDataEraser implements OrganizationDataEraser {
  constructor(private readonly database: Database) {}

  async eraseAll(organizationId: string): Promise<void> {
    const { client } = this.database;
    const where = { organizationId };
    // Les postes d'abord : ils emportent leurs exigences, qui retiennent les compétences.
    await client.position.deleteMany({ where });
    await client.shiftTemplate.deleteMany({ where });
    await client.site.deleteMany({ where });
    await client.skill.deleteMany({ where });
  }
}
