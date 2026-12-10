import type { WeeklyCoverage } from '@trame/api/demand/domain';
import type { WeeklyCoverageRepository } from '../lib/ports/weekly-coverage.repository';
import { WeeklyCoverageChangedError } from '../lib/weekly-coverage/weekly-coverage-changed.error';

/** Dépôt en mémoire, pour les tests. */
export class InMemoryWeeklyCoverageRepository implements WeeklyCoverageRepository {
  private readonly coverages = new Map<string, WeeklyCoverage>();

  async save(coverage: WeeklyCoverage): Promise<void> {
    const key = keyOf(coverage.organizationId, coverage.siteId, coverage.weekStartsOn);
    const storedRevision = this.coverages.get(key)?.revision ?? 0;
    if (storedRevision !== coverage.revision - 1) {
      throw new WeeklyCoverageChangedError();
    }
    this.coverages.set(key, coverage);
  }

  async find(
    organizationId: string,
    siteId: string,
    weekStartsOn: Temporal.PlainDate,
  ): Promise<WeeklyCoverage | undefined> {
    return this.coverages.get(keyOf(organizationId, siteId, weekStartsOn));
  }
}

function keyOf(organizationId: string, siteId: string, weekStartsOn: Temporal.PlainDate): string {
  return `${organizationId}/${siteId}/${weekStartsOn.toString()}`.toLowerCase();
}
