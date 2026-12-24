export { DemandModule, type DemandModuleOptions } from './lib/demand.module';
export { SITE_CATALOG } from './lib/injection-tokens';
// Dépôt, pour assembler une unité de travail hors de Nest (ADR-0038).
export { PrismaWeeklyCoverageRepository } from './lib/persistence/prisma-weekly-coverage.repository';
export { PrismaDemandDataEraser } from './lib/persistence/prisma-demand-data-eraser';
