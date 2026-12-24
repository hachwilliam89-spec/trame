import type { Database } from '@trame/api/database';
import type { StaffDataEraser } from '@trame/api/staff/application';

/** À appeler dans une unité de travail : une purge interrompue ne laisse rien à moitié. */
export class PrismaStaffDataEraser implements StaffDataEraser {
  constructor(private readonly database: Database) {}

  async eraseAll(organizationId: string): Promise<void> {
    const { client } = this.database;
    const where = { organizationId };
    // Contrats, habilitations et absences suivent leur salarié (ON DELETE CASCADE).
    await client.employee.deleteMany({ where });
  }
}
