import { Module } from '@nestjs/common';
import {
  GetSite,
  ListPositions,
  ListShiftTemplates,
  ListSkills,
} from '@trame/api/organization/application';
import { OrganizationModule } from '@trame/api/organization/infrastructure';
import { GetSiteRuleParameters } from '@trame/api/rules/application';
import { CheckAdjustments, GetCurrentPlanning } from '@trame/api/scheduling/application';
import { ListContracts, ListEmployees, ListWeekAbsences } from '@trame/api/staff/application';
import { CLOCK } from '@trame/platform/clock';
import { rulesModule, staffModule } from '../../context-modules';
import { scheduleGenerationModule } from '../../scheduling/schedule-generation-context';
import { AdmitDemoRequest } from '../access/admit-demo-request';
import { DemoAccessModule } from '../access/demo-access.module';
import { DEMO_SESSIONS } from '../access/demo-session.controller';
import { ReadAssistantCatalog } from './assistant-catalog';
import { AssistantReaders } from './assistant-readers';
import { AssistantServerFactory } from './assistant-server.factory';
import { CheckAssistantChange } from './check-assistant-change';
import { McpController } from './mcp.controller';
import { ReadAssistantConstraints } from './read-assistant-constraints';
import { ReadAssistantContext } from './read-assistant-context';
import { ReadAssistantCoverage } from './read-assistant-coverage';
import { ReadAssistantEmployees } from './read-assistant-employees';
import { ReadAssistantPlanning } from './read-assistant-planning';

/** Serveur MCP de la démonstration, que lit un assistant autorisé par le visiteur (ADR-0046). */
@Module({
  imports: [
    DemoAccessModule,
    OrganizationModule,
    staffModule,
    rulesModule,
    scheduleGenerationModule,
  ],
  controllers: [McpController],
  providers: [
    {
      provide: ReadAssistantEmployees,
      inject: [ListEmployees, ListContracts],
      useFactory: (listEmployees: ListEmployees, listContracts: ListContracts) =>
        new ReadAssistantEmployees(listEmployees, listContracts),
    },
    {
      provide: ReadAssistantContext,
      inject: [GetSite, ListPositions, ListShiftTemplates, ListSkills, ReadAssistantEmployees],
      useFactory: (...useCases: ConstructorParameters<typeof ReadAssistantContext>) =>
        new ReadAssistantContext(...useCases),
    },
    {
      provide: ReadAssistantCatalog,
      inject: [ListPositions, ListShiftTemplates, ListSkills, ListEmployees],
      useFactory: (...useCases: ConstructorParameters<typeof ReadAssistantCatalog>) =>
        new ReadAssistantCatalog(...useCases),
    },
    {
      provide: ReadAssistantPlanning,
      inject: [GetCurrentPlanning, ReadAssistantCatalog],
      useFactory: (...useCases: ConstructorParameters<typeof ReadAssistantPlanning>) =>
        new ReadAssistantPlanning(...useCases),
    },
    {
      provide: ReadAssistantCoverage,
      inject: [GetCurrentPlanning, ReadAssistantCatalog],
      useFactory: (...useCases: ConstructorParameters<typeof ReadAssistantCoverage>) =>
        new ReadAssistantCoverage(...useCases),
    },
    {
      provide: ReadAssistantConstraints,
      inject: [GetSite, GetSiteRuleParameters, ListWeekAbsences, ReadAssistantCatalog],
      useFactory: (...useCases: ConstructorParameters<typeof ReadAssistantConstraints>) =>
        new ReadAssistantConstraints(...useCases),
    },
    {
      provide: CheckAssistantChange,
      inject: [GetCurrentPlanning, ReadAssistantCatalog, CheckAdjustments],
      useFactory: (...useCases: ConstructorParameters<typeof CheckAssistantChange>) =>
        new CheckAssistantChange(...useCases),
    },
    {
      provide: AssistantReaders,
      inject: [
        ReadAssistantContext,
        ReadAssistantPlanning,
        ReadAssistantCoverage,
        ReadAssistantConstraints,
        CheckAssistantChange,
      ],
      useFactory: (...readers: ConstructorParameters<typeof AssistantReaders>) =>
        new AssistantReaders(...readers),
    },
    {
      provide: AssistantServerFactory,
      inject: [DEMO_SESSIONS, AdmitDemoRequest, AssistantReaders, CLOCK],
      useFactory: (...dependencies: ConstructorParameters<typeof AssistantServerFactory>) =>
        new AssistantServerFactory(...dependencies),
    },
  ],
})
export class AssistantModule {}
