import type { SiteRuleParameters } from '@trame/api/rules/domain';
import type { SiteRuleParametersRepository } from '../lib/ports/site-rule-parameters.repository';
import { RuleParametersChangedError } from '../lib/site-rule-parameters/rule-parameters-changed.error';

/** Dépôt en mémoire, pour les tests. */
export class InMemorySiteRuleParametersRepository implements SiteRuleParametersRepository {
  private readonly parameters = new Map<string, SiteRuleParameters>();

  async find(organizationId: string, siteId: string): Promise<SiteRuleParameters | undefined> {
    return this.parameters.get(keyOf(organizationId, siteId));
  }

  async save(parameters: SiteRuleParameters): Promise<void> {
    const key = keyOf(parameters.organizationId, parameters.siteId);
    const storedRevision = this.parameters.get(key)?.revision ?? 0;
    if (storedRevision !== parameters.revision - 1) {
      throw new RuleParametersChangedError();
    }
    this.parameters.set(key, parameters);
  }
}

function keyOf(organizationId: string, siteId: string): string {
  return `${organizationId}/${siteId}`.toLowerCase();
}
