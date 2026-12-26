import type { Clock } from '@trame/platform/clock';

/** Organisations à purger, et effacement de chacune tout ou rien. */
export interface DemoPurge {
  /** Ferme les sessions échues : leurs organisations rejoignent celles à purger. */
  retireExpiredSessions(now: Temporal.Instant): Promise<void>;
  /** Demandes d'assistant sans suite, et jetons échus d'une démonstration encore ouverte. */
  forgetExpiredAuthorizations(now: Temporal.Instant): Promise<void>;
  listDue(now: Temporal.Instant): Promise<string[]>;
  /** Faux si une autre purge s'en charge ou l'a déjà terminée. */
  purge(organizationId: string): Promise<boolean>;
}

export interface PurgeReport {
  purged: number;
  failed: number;
}

/** Efface les démonstrations terminées. L'échec d'une organisation n'empêche pas les suivantes. */
export class PurgeDemos {
  constructor(
    private readonly demos: DemoPurge,
    private readonly clock: Clock,
  ) {}

  async execute(): Promise<PurgeReport> {
    const now = this.clock.now();
    await this.demos.retireExpiredSessions(now);
    await this.demos.forgetExpiredAuthorizations(now);
    const report: PurgeReport = { purged: 0, failed: 0 };
    for (const organizationId of await this.demos.listDue(now)) {
      try {
        report.purged += (await this.demos.purge(organizationId)) ? 1 : 0;
      } catch {
        // Elle reste à purger : le passage suivant la reprend.
        report.failed += 1;
      }
    }
    return report;
  }
}
