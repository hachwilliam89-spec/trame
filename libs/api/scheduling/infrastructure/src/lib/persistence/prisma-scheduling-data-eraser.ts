import type { Database } from '@trame/api/database';
import type { SchedulingDataEraser } from '@trame/api/scheduling/application';

/** À appeler dans une unité de travail : une purge interrompue ne laisse rien à moitié. */
export class PrismaSchedulingDataEraser implements SchedulingDataEraser {
  constructor(private readonly database: Database) {}

  async eraseAll(organizationId: string): Promise<void> {
    const { client } = this.database;
    const where = { organizationId };
    await client.diagnosticEvent.deleteMany({ where });
    await client.diagnosticRun.deleteMany({ where });
    // Attend la fin d'un rapport en cours d'enregistrement, qui verrouille sa génération.
    await client.scheduleGeneration.deleteMany({ where });
    // Ensuite seulement : ce rapport a pu ajouter son reçu. Sans la demande, un résultat tardif
    // ne correspond plus à rien et part en rebut.
    await client.inboxReceipt.deleteMany({ where });
    await client.outboxMessage.deleteMany({ where });
  }
}
