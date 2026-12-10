import type { SiteRuleParameters } from '@trame/api/rules/domain';

/** Paramètres des règles enregistrés, site par site. Chaque lecture est limitée à une organisation. */
export interface SiteRuleParametersRepository {
  /** `undefined` si le site n'a jamais défini ses paramètres : il applique les valeurs légales. */
  find(organizationId: string, siteId: string): Promise<SiteRuleParameters | undefined>;

  /**
   * Enregistre les paramètres, seulement si le site en est toujours à la révision précédente
   * (`parameters.revision - 1`, 0 pour un site qui n'a rien défini). Sinon, lève
   * `RuleParametersChangedError` sans rien modifier. Vérification et écriture sont atomiques.
   */
  save(parameters: SiteRuleParameters): Promise<void>;
}
