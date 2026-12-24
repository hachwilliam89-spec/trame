import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { PurgeDemos } from './purge-demos';

const PURGE_INTERVAL_MS = 10 * 60_000;

/**
 * Purge au démarrage puis dix minutes après la fin de la précédente. Elle tourne même quand la
 * démonstration est fermée : les données déjà créées doivent disparaître à l'heure.
 */
@Injectable()
export class DemoPurgeSchedule implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(DemoPurgeSchedule.name);
  private timer?: ReturnType<typeof setTimeout>;
  private stopped = false;
  private running?: Promise<void>;

  constructor(private readonly purgeDemos: PurgeDemos) {}

  onApplicationBootstrap(): void {
    this.schedule(0);
  }

  async onModuleDestroy(): Promise<void> {
    this.stopped = true;
    clearTimeout(this.timer);
    await this.running;
  }

  private schedule(delay: number): void {
    if (this.stopped) {
      return;
    }
    this.timer = setTimeout(() => {
      this.running = this.purge();
    }, delay);
    this.timer.unref();
  }

  private async purge(): Promise<void> {
    try {
      const report = await this.purgeDemos.execute();
      if (report.purged > 0 || report.failed > 0) {
        this.logger.log({ event: 'demos_purged', ...report });
      }
    } catch (error) {
      this.logger.warn({
        event: 'demo_purge_failed',
        errorType: error instanceof Error ? error.constructor.name : 'UnknownError',
      });
    } finally {
      this.schedule(PURGE_INTERVAL_MS);
    }
  }
}
