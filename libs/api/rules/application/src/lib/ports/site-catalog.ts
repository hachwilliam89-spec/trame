/**
 * Ce que `rules` a besoin de savoir du contexte `organization`. Les contextes ne s'importent pas
 * (AGENTS.md, règle 4) : l'application assemble l'adaptateur, qui appelle les use cases publics
 * d'`organization`.
 */
export interface SiteCatalog {
  /** Vrai si le site existe dans cette organisation. */
  hasSite(organizationId: string, siteId: string): Promise<boolean>;
}
