import { type Database, type PrismaService, runAtomically } from '@trame/api/database';
import type { Clock } from '@trame/platform/clock';
import type { IdGenerator } from '@trame/platform/ids';
import { type DemoPreparationSteps, assembleDemoPreparationSteps } from './demo-planning-steps';
import type { DemoUnitOfWork } from './load-demo-warehouse';
import { prismaDemoPreparationRepositories } from './prisma-demo-repositories';

/** Mesuré sous la seconde sur PostgreSQL local ; la marge couvre un VPS chargé. */
const LOADING_TIMEOUT_MS = 30_000;

/**
 * Chargement ou préparation dans une transaction PostgreSQL, assemblé sur son client (ADR-0038). Un verrou
 * consultatif par organisation, pris en premier, fait attendre un second chargement simultané :
 * il ne vérifie l'absence de site qu'après la validation du premier, et le voit.
 */
export class PrismaDemoUnitOfWork implements DemoUnitOfWork<DemoPreparationSteps> {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
  ) {}

  run<Result>(
    organizationId: string,
    work: (steps: DemoPreparationSteps) => Promise<Result>,
  ): Promise<Result> {
    return runLockedForDemo(this.prisma, organizationId, (database) => {
      const repositories = prismaDemoPreparationRepositories(database);
      return work(assembleDemoPreparationSteps(repositories, this.clock, this.ids));
    });
  }
}

/** Ouvre la transaction d'une unité de travail et prend d'abord le verrou de l'organisation. */
export function runLockedForDemo<Result>(
  prisma: PrismaService,
  organizationId: string,
  work: (database: Database) => Promise<Result>,
): Promise<Result> {
  return runAtomically(prisma, { timeoutMs: LOADING_TIMEOUT_MS }, async (database) => {
    await lockDemoLoading(database, organizationId);
    return work(database);
  });
}

/**
 * Verrou libéré à la fin de la transaction. La clé prend l'UUID en minuscules : PostgreSQL lit
 * toutes ses graphies comme la même organisation. Deux organisations dont les clés auraient le
 * même condensat ne feraient que s'attendre : la vérification du site reste exacte.
 */
async function lockDemoLoading(database: Database, organizationId: string): Promise<void> {
  const key = `trame.demo.${organizationId.toLowerCase()}`;
  await database.client
    .$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}::text, 0))`;
}
