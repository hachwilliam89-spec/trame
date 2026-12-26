import { ScheduleGenerationModule } from '@trame/api/scheduling/infrastructure';
import { SchedulingEngineModule } from './scheduling-engine.module';
import { SchedulingWeekPlanningModule } from './scheduling-week-planning.module';

/**
 * Définition unique de la génération, pour l'application et l'assistant qui lit le planning. Dans un
 * fichier à part : elle importe les autres contextes, que `context-modules.ts` définit déjà.
 */
export const scheduleGenerationModule = ScheduleGenerationModule.forRoot({
  weekPlanning: SchedulingWeekPlanningModule,
  engine: SchedulingEngineModule,
});
