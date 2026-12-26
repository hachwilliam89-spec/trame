import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { Database, PrismaService } from '@trame/api/database';
import { CLOCK, type Clock } from '@trame/platform/clock';
import { ID_GENERATOR, type IdGenerator } from '@trame/platform/ids';
import type { Env } from '../../../config/env.schema';
import { ScenarioImportController } from '../import/scenario-import.controller';
import { AdmitDemoRequest } from './admit-demo-request';
import type { DemoLimits } from './demo-limits';
import { DemoPurgeSchedule } from './demo-purge-schedule';
import { DemoQuotaInterceptor } from './demo-quota.interceptor';
import { DEMO_SESSIONS, DemoSessionController } from './demo-session.controller';
import type { DemoSessions } from './demo-sessions';
import { EnterDemo } from './enter-demo';
import { PrismaAdmissionUnitOfWork } from './prisma-admission-unit-of-work';
import { PrismaDemoEntryUnitOfWork } from './prisma-demo-entry-unit-of-work';
import { PrismaDemoPurge } from './prisma-demo-purge';
import { PrismaDemoSessions } from './prisma-demo-sessions';
import { PurgeDemos } from './purge-demos';
import { ReplaceDemoScenario } from './replace-demo-scenario';

const DEMO_LIMITS = Symbol('DEMO_LIMITS');

@Module({
  controllers: [DemoSessionController, ScenarioImportController],
  providers: [
    {
      provide: DEMO_LIMITS,
      inject: [ConfigService],
      useFactory: demoLimitsOf,
    },
    {
      provide: DEMO_SESSIONS,
      inject: [Database],
      useFactory: (database: Database) => new PrismaDemoSessions(database),
    },
    {
      provide: PrismaDemoEntryUnitOfWork,
      inject: [PrismaService, CLOCK, ID_GENERATOR],
      useFactory: (prisma: PrismaService, clock: Clock, ids: IdGenerator) =>
        new PrismaDemoEntryUnitOfWork(prisma, clock, ids),
    },
    {
      provide: EnterDemo,
      inject: [DEMO_SESSIONS, PrismaDemoEntryUnitOfWork, CLOCK, ID_GENERATOR, DEMO_LIMITS],
      useFactory: (
        sessions: DemoSessions,
        unitOfWork: PrismaDemoEntryUnitOfWork,
        clock: Clock,
        ids: IdGenerator,
        limits: DemoLimits,
      ) => new EnterDemo(sessions, unitOfWork, clock, ids, limits),
    },
    {
      provide: ReplaceDemoScenario,
      inject: [PrismaDemoEntryUnitOfWork, CLOCK, ID_GENERATOR, DEMO_LIMITS],
      useFactory: (
        unitOfWork: PrismaDemoEntryUnitOfWork,
        clock: Clock,
        ids: IdGenerator,
        limits: DemoLimits,
      ) => new ReplaceDemoScenario(unitOfWork, clock, ids, limits),
    },
    {
      provide: AdmitDemoRequest,
      inject: [PrismaService, ID_GENERATOR, CLOCK, DEMO_LIMITS],
      useFactory: (prisma: PrismaService, ids: IdGenerator, clock: Clock, limits: DemoLimits) =>
        new AdmitDemoRequest(new PrismaAdmissionUnitOfWork(prisma, ids), clock, limits),
    },
    { provide: APP_INTERCEPTOR, useClass: DemoQuotaInterceptor },
    {
      provide: PurgeDemos,
      inject: [PrismaService, CLOCK],
      useFactory: (prisma: PrismaService, clock: Clock) =>
        new PurgeDemos(new PrismaDemoPurge(prisma), clock),
    },
    DemoPurgeSchedule,
  ],
  exports: [DEMO_SESSIONS, AdmitDemoRequest],
})
export class DemoAccessModule {}

function demoLimitsOf(config: ConfigService<Env, true>): DemoLimits {
  return {
    generationsPerHour: config.get('DEMO_GENERATIONS_PER_HOUR', { infer: true }),
    writesPerHour: config.get('DEMO_WRITES_PER_HOUR', { infer: true }),
    resetsPerHour: config.get('DEMO_RESETS_PER_HOUR', { infer: true }),
    assistantReadsPerHour: config.get('DEMO_ASSISTANT_READS_PER_HOUR', { infer: true }),
    assistantProposalsPerHour: config.get('DEMO_ASSISTANT_PROPOSALS_PER_HOUR', { infer: true }),
    activeSessions: config.get('DEMO_MAX_ACTIVE_SESSIONS', { infer: true }),
    pendingGenerations: config.get('DEMO_MAX_PENDING_GENERATIONS', { infer: true }),
  };
}
