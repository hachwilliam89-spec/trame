import type { PrismaService } from '@trame/api/database';
import type { Clock } from '@trame/platform/clock';
import type { IdGenerator } from '@trame/platform/ids';
import { assembleDemoPreparationSteps } from '../demo-planning-steps';
import type { DemoUnitOfWork } from '../load-demo-warehouse';
import { prismaDemoPreparationRepositories } from '../prisma-demo-repositories';
import { runLockedForDemo } from '../prisma-demo-unit-of-work';
import type { DemoEntrySteps } from './enter-demo';
import { PrismaDemoSessions } from './prisma-demo-sessions';

/** La préparation et la session du visiteur dans une même transaction PostgreSQL. */
export class PrismaDemoEntryUnitOfWork implements DemoUnitOfWork<DemoEntrySteps> {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
  ) {}

  run<Result>(
    organizationId: string,
    work: (steps: DemoEntrySteps) => Promise<Result>,
  ): Promise<Result> {
    return runLockedForDemo(this.prisma, organizationId, (database) => {
      const repositories = prismaDemoPreparationRepositories(database);
      return work({
        ...assembleDemoPreparationSteps(repositories, this.clock, this.ids),
        sessions: new PrismaDemoSessions(database),
      });
    });
  }
}
