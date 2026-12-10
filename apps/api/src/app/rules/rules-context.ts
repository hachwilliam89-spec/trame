import { RulesModule } from '@trame/api/rules/infrastructure';
import { RulesSiteCatalogModule } from './rules-site-catalog.module';

/**
 * Définition unique du contexte `rules`, dans un fichier à part : la génération l'importera pour
 * lire les valeurs des règles (US-094, PR 3b) sans former de boucle avec `context-modules.ts`.
 */
export const rulesModule = RulesModule.forRoot({ siteCatalog: RulesSiteCatalogModule });
