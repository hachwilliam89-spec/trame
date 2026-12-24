export { RulesModule, type RulesModuleOptions } from './lib/rules.module';
export { SITE_CATALOG } from './lib/injection-tokens';
// Dépôt, pour assembler une unité de travail hors de Nest (ADR-0038).
export { PrismaSiteRuleParametersRepository } from './lib/persistence/prisma-site-rule-parameters.repository';
export { PrismaRulesDataEraser } from './lib/persistence/prisma-rules-data-eraser';
