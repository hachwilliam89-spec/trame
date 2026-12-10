import { type RuleValues, SiteRuleParameters } from '@trame/api/rules/domain';
import type { Clock } from '@trame/platform/clock';
import { ensureSiteExists } from '../ensure-site-exists';
import type { SiteCatalog } from '../ports/site-catalog';
import type { SiteRuleParametersRepository } from '../ports/site-rule-parameters.repository';
import { RuleParametersChangedError } from './rule-parameters-changed.error';

export interface DefineSiteRuleParametersCommand {
  organizationId: string;
  siteId: string;
  /** Toutes les règles réglables, en minutes. */
  values: RuleValues;
  /** Révision lue avant la modification ; 0 pour un site aux valeurs légales. */
  expectedRevision: number;
  /** Identifiant de l'utilisateur, gardé avec la définition. */
  updatedBy: string;
}

/**
 * Définit les valeurs des règles réglables d'un site (US-094), seulement si elles n'ont pas
 * changé depuis la révision lue (`RuleParametersChangedError`).
 */
export class DefineSiteRuleParameters {
  constructor(
    private readonly catalog: SiteCatalog,
    private readonly parameters: SiteRuleParametersRepository,
    private readonly clock: Clock,
  ) {}

  async execute(command: DefineSiteRuleParametersCommand): Promise<SiteRuleParameters> {
    await ensureSiteExists(this.catalog, command.organizationId, command.siteId);
    const current =
      (await this.parameters.find(command.organizationId, command.siteId)) ??
      SiteRuleParameters.legalDefaults(command.organizationId, command.siteId);
    if (current.revision !== command.expectedRevision) {
      throw new RuleParametersChangedError();
    }
    const redefined = current.redefine(command.values, this.clock.now(), command.updatedBy);
    await this.parameters.save(redefined);
    return redefined;
  }
}
