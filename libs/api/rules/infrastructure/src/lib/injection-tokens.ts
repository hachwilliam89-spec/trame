/** Jeton du dépôt des paramètres de règles. Les tests HTTP y substituent le dépôt en mémoire. */
export const SITE_RULE_PARAMETERS_REPOSITORY = Symbol('SITE_RULE_PARAMETERS_REPOSITORY');

/**
 * Jeton du port `SiteCatalog`. L'application fournit l'adaptateur, qui appelle les use cases
 * publics du contexte `organization` (AGENTS.md, règle 4).
 */
export const SITE_CATALOG = Symbol('SITE_CATALOG');
