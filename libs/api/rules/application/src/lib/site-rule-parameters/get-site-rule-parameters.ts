import { SiteRuleParameters } from '@trame/api/rules/domain';
import { ensureSiteExists } from '../ensure-site-exists';
import type { SiteCatalog } from '../ports/site-catalog';
import type { SiteRuleParametersRepository } from '../ports/site-rule-parameters.repository';

export interface GetSiteRuleParametersQuery {
  organizationId: string;
  siteId: string;
}

/**
 * Lit les paramètres des règles d'un site ; les valeurs légales, à la révision 0, s'il n'en a
 * défini aucun. Use case public : la génération y lit les valeurs à appliquer (US-094).
 */
export class GetSiteRuleParameters {
  constructor(
    private readonly catalog: SiteCatalog,
    private readonly parameters: SiteRuleParametersRepository,
  ) {}

  async execute(query: GetSiteRuleParametersQuery): Promise<SiteRuleParameters> {
    await ensureSiteExists(this.catalog, query.organizationId, query.siteId);
    const stored = await this.parameters.find(query.organizationId, query.siteId);
    return stored ?? SiteRuleParameters.legalDefaults(query.organizationId, query.siteId);
  }
}
