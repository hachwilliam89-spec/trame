import { type PrismaService, runAtomically } from '@trame/api/database';
import {
  PrismaPendingGenerations,
  PrismaScheduleGenerations,
} from '@trame/api/scheduling/infrastructure';
import type { IdGenerator } from '@trame/platform/ids';
import type { AdmissionSteps, AdmissionUnitOfWork } from './admit-demo-request';
import { PrismaDemoCapacity, PrismaDemoUsages } from './prisma-demo-usages';

/** Une admission peut attendre une entrée en cours, qui garde le verrou commun moins d'une seconde. */
const ADMISSION_TIMEOUT_MS = 10_000;

export class PrismaAdmissionUnitOfWork implements AdmissionUnitOfWork {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ids: IdGenerator,
  ) {}

  run<Result>(work: (steps: AdmissionSteps) => Promise<Result>): Promise<Result> {
    return runAtomically(this.prisma, { timeoutMs: ADMISSION_TIMEOUT_MS }, (database) =>
      work({
        usages: new PrismaDemoUsages(database, this.ids),
        capacity: new PrismaDemoCapacity(database),
        generations: new PrismaScheduleGenerations(database),
        pendingGenerations: new PrismaPendingGenerations(database),
      }),
    );
  }
}
