import { type DynamicModule, Module, type ModuleMetadata, type Provider } from '@nestjs/common';
import {
  type AdjustmentChecker,
  AdjustSchedule,
  CheckAdjustments,
  GetCurrentPlanning,
  GetScheduleDraft,
  GetScheduleGeneration,
  GetWeekScheduleGenerations,
  ProposeAdjustment,
  ReadScheduleGenerationProgress,
  RecalculateSchedule,
  ReviewProposals,
  ReviseScheduleDraft,
  type ScheduleDrafts,
  type ScheduleGenerationProgress,
  type ScheduleGenerations,
  StartScheduleGeneration,
  type WeekPlanningSource,
} from '@trame/api/scheduling/application';
import { CLOCK, type Clock } from '@trame/platform/clock';
import { ID_GENERATOR, type IdGenerator } from '@trame/platform/ids';
import {
  ADJUSTMENT_CHECKER,
  SCHEDULE_DRAFTS,
  SCHEDULE_GENERATION_PROGRESS,
  SCHEDULE_GENERATIONS,
  WEEK_PLANNING_SOURCE,
} from './generation.tokens';
import { AdjustmentChecksController } from './http/adjustment-checks.controller';
import { AdjustmentProposalsController } from './http/adjustment-proposals.controller';
import { ScheduleDraftsController } from './http/schedule-drafts.controller';
import { ScheduleGenerationProgressController } from './http/schedule-generation-progress.controller';
import { ScheduleGenerationsController } from './http/schedule-generations.controller';
import { PrismaScheduleDrafts } from './persistence/prisma-schedule-drafts';
import { PrismaScheduleGenerationProgress } from './persistence/prisma-schedule-generation-progress';
import { PrismaScheduleGenerations } from './persistence/prisma-schedule-generations';
import { proposalProviders } from './proposal-providers';

type ImportedModule = NonNullable<ModuleMetadata['imports']>[number];

export interface ScheduleGenerationModuleOptions {
  /** Module de l'application qui fournit et exporte le port `WEEK_PLANNING_SOURCE`. */
  weekPlanning: ImportedModule;
  /** Module de l'application qui fournit et exporte le port `ADJUSTMENT_CHECKER`. */
  engine: ImportedModule;
}

/** Brouillon des ajustements à la main (US-073). */
const draftProviders: Provider[] = [
  {
    provide: GetScheduleDraft,
    inject: [SCHEDULE_GENERATIONS, SCHEDULE_DRAFTS],
    useFactory: (generations: ScheduleGenerations, drafts: ScheduleDrafts) =>
      new GetScheduleDraft(generations, drafts),
  },
  {
    provide: GetCurrentPlanning,
    inject: [SCHEDULE_GENERATIONS, SCHEDULE_DRAFTS, WEEK_PLANNING_SOURCE],
    useFactory: (
      generations: ScheduleGenerations,
      drafts: ScheduleDrafts,
      planning: WeekPlanningSource,
    ) => new GetCurrentPlanning(generations, drafts, planning),
  },
  {
    provide: AdjustSchedule,
    inject: [
      SCHEDULE_GENERATIONS,
      SCHEDULE_DRAFTS,
      WEEK_PLANNING_SOURCE,
      ADJUSTMENT_CHECKER,
      CLOCK,
    ],
    useFactory: (
      generations: ScheduleGenerations,
      drafts: ScheduleDrafts,
      planning: WeekPlanningSource,
      checker: AdjustmentChecker,
      clock: Clock,
    ) => new AdjustSchedule(generations, drafts, planning, checker, clock),
  },
  {
    provide: ReviseScheduleDraft,
    inject: [SCHEDULE_GENERATIONS, SCHEDULE_DRAFTS, CLOCK],
    useFactory: (generations: ScheduleGenerations, drafts: ScheduleDrafts, clock: Clock) =>
      new ReviseScheduleDraft(generations, drafts, clock),
  },
  {
    provide: RecalculateSchedule,
    inject: [StartScheduleGeneration, SCHEDULE_GENERATIONS, SCHEDULE_DRAFTS],
    useFactory: (
      start: StartScheduleGeneration,
      generations: ScheduleGenerations,
      drafts: ScheduleDrafts,
    ) => new RecalculateSchedule(start, generations, drafts),
  },
];

/** Ce que les autres modules de l'application appellent, comme le serveur MCP (#168). */
const publicUseCases = [
  CheckAdjustments,
  GetCurrentPlanning,
  GetScheduleGeneration,
  ProposeAdjustment,
  ReviewProposals,
];

/**
 * Génération du planning d'une semaine (US-061) : lancement, lecture et progression par HTTP. Le
 * relais publie la demande et reçoit le résultat (`ScheduleTransport`). La vérification d'un
 * ajustement à la main (US-070) appelle le moteur directement.
 * Requiert `DatabaseModule`, `ClockModule` et `IdsModule` dans l'application.
 */
@Module({})
export class ScheduleGenerationModule {
  static forRoot(options: ScheduleGenerationModuleOptions): DynamicModule {
    return {
      module: ScheduleGenerationModule,
      imports: [options.weekPlanning, options.engine],
      controllers: [
        ScheduleGenerationsController,
        ScheduleGenerationProgressController,
        AdjustmentChecksController,
        ScheduleDraftsController,
        AdjustmentProposalsController,
      ],
      providers: [
        { provide: SCHEDULE_GENERATIONS, useClass: PrismaScheduleGenerations },
        { provide: SCHEDULE_DRAFTS, useClass: PrismaScheduleDrafts },
        { provide: SCHEDULE_GENERATION_PROGRESS, useClass: PrismaScheduleGenerationProgress },
        {
          provide: ReadScheduleGenerationProgress,
          inject: [SCHEDULE_GENERATION_PROGRESS],
          useFactory: (progress: ScheduleGenerationProgress) =>
            new ReadScheduleGenerationProgress(progress),
        },
        {
          provide: StartScheduleGeneration,
          inject: [SCHEDULE_GENERATIONS, WEEK_PLANNING_SOURCE, CLOCK, ID_GENERATOR],
          useFactory: (
            generations: ScheduleGenerations,
            planning: WeekPlanningSource,
            clock: Clock,
            ids: IdGenerator,
          ) => new StartScheduleGeneration(generations, planning, clock, ids),
        },
        {
          provide: GetScheduleGeneration,
          inject: [SCHEDULE_GENERATIONS],
          useFactory: (generations: ScheduleGenerations) => new GetScheduleGeneration(generations),
        },
        {
          provide: CheckAdjustments,
          inject: [SCHEDULE_GENERATIONS, SCHEDULE_DRAFTS, ADJUSTMENT_CHECKER],
          useFactory: (
            generations: ScheduleGenerations,
            drafts: ScheduleDrafts,
            checker: AdjustmentChecker,
          ) => new CheckAdjustments(generations, drafts, checker),
        },
        ...draftProviders,
        ...proposalProviders,
        {
          provide: GetWeekScheduleGenerations,
          inject: [SCHEDULE_GENERATIONS, WEEK_PLANNING_SOURCE],
          useFactory: (generations: ScheduleGenerations, planning: WeekPlanningSource) =>
            new GetWeekScheduleGenerations(generations, planning),
        },
      ],
      exports: publicUseCases,
    };
  }
}
