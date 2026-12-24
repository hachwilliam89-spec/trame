export { SchedulingModule } from './lib/scheduling.module';
export { ScheduleGenerationModule } from './lib/schedule-generation.module';
export { ScheduleReadModule } from './lib/schedule-read.module';
export { WEEK_PLANNING_SOURCE } from './lib/generation.tokens';
export { DiagnosticTransport } from './lib/transport/diagnostic-transport';
export { ScheduleTransport } from './lib/transport/schedule-transport';
// Dépôt, pour assembler une unité de travail hors de Nest (ADR-0038).
export { PrismaScheduleGenerations } from './lib/persistence/prisma-schedule-generations';
export { PrismaSchedulingDataEraser } from './lib/persistence/prisma-scheduling-data-eraser';
export { PrismaPendingGenerations } from './lib/persistence/prisma-pending-generations';
