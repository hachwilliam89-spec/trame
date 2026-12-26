import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Database, DatabaseModule, DatabaseReadiness } from '@trame/api/database';
import { ScheduleGenerationModule, SchedulingModule } from '@trame/api/scheduling/infrastructure';
import { OrganizationModule } from '@trame/api/organization/infrastructure';
import { AuthModule } from '@trame/platform/auth';
import { CLOCK, ClockModule } from '@trame/platform/clock';
import { ConfigModule } from '@trame/platform/config';
import { HealthModule } from '@trame/platform/health';
import { IdsModule } from '@trame/platform/ids';
import { LoggingModule } from '@trame/platform/logging';
import { ProblemDetailsModule } from '@trame/platform/problem-details';
import { type Env, envSchema } from '../config/env.schema';
import { DemoAccessModule } from './demo/access/demo-access.module';
import { AssistantModule } from './demo/assistant/assistant.module';
import { AssistantAuthorizationModule } from './demo/assistant/authorization/assistant-authorization.module';
import { AssistantAuthorizations } from './demo/assistant/authorization/assistant-authorizations';
import { demandModule, rulesModule, staffModule } from './context-modules';
import { SchedulingEngineModule } from './scheduling/scheduling-engine.module';
import { SchedulingWeekPlanningModule } from './scheduling/scheduling-week-planning.module';
import { trameAuthOptions } from './trame-auth-options';

@Module({
  imports: [
    ConfigModule.forRoot({ schema: envSchema }),
    LoggingModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        level: config.get('LOG_LEVEL', { infer: true }),
        pretty: config.get('NODE_ENV', { infer: true }) === 'development',
        quietPaths: ['/api/v1/health'],
      }),
    }),
    ProblemDetailsModule,
    ClockModule,
    DatabaseModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        url: config.get('DATABASE_URL', { infer: true }),
      }),
    }),
    HealthModule.forRoot({ indicators: [DatabaseReadiness] }),
    AuthModule.forRootAsync({
      imports: [AssistantAuthorizationModule],
      inject: [ConfigService, CLOCK, Database, AssistantAuthorizations],
      useFactory: trameAuthOptions,
    }),
    IdsModule,
    // Contextes métier.
    OrganizationModule,
    SchedulingModule,
    ScheduleGenerationModule.forRoot({
      weekPlanning: SchedulingWeekPlanningModule,
      engine: SchedulingEngineModule,
    }),
    staffModule,
    demandModule,
    rulesModule,
    DemoAccessModule,
    AssistantAuthorizationModule,
    AssistantModule,
  ],
})
export class AppModule {}
