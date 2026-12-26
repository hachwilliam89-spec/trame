import type { PrismaService } from '@trame/api/database';
import type { Clock } from '@trame/platform/clock';
import type { IdGenerator } from '@trame/platform/ids';
import { assembleDemoPreparationSteps } from '../demo-planning-steps';
import type { DemoUnitOfWork } from '../load-demo-warehouse';
import { prismaDemoPreparationRepositories } from '../prisma-demo-repositories';
import { runLockedForDemo } from '../prisma-demo-unit-of-work';
import type { DemoReplacementSteps } from './replace-demo-scenario';
import { PrismaDemoSessions } from './prisma-demo-sessions';
import { PrismaDemoCapacity, PrismaDemoUsages } from './prisma-demo-usages';
import { PrismaRetiredOrganizations } from './prisma-retired-organizations';

/** Entrée d'un visiteur ou remplacement de son scénario, dans une même transaction PostgreSQL. */
export class PrismaDemoEntryUnitOfWork implements DemoUnitOfWork<DemoReplacementSteps> {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
  ) {}

  run<Result>(
    organizationId: string,
    work: (steps: DemoReplacementSteps) => Promise<Result>,
  ): Promise<Result> {
    return runLockedForDemo(this.prisma, organizationId, (database) => {
      const repositories = prismaDemoPreparationRepositories(database);
      return work({
        ...assembleDemoPreparationSteps(repositories, this.clock, this.ids),
        sessions: new PrismaDemoSessions(database),
        usages: new PrismaDemoUsages(database, this.ids),
        capacity: new PrismaDemoCapacity(database),
        retiredOrganizations: new PrismaRetiredOrganizations(database),
      });
    });
  }
}
