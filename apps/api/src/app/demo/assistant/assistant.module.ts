import { Module } from '@nestjs/common';
import {
  GetSite,
  ListPositions,
  ListShiftTemplates,
  ListSkills,
} from '@trame/api/organization/application';
import { OrganizationModule } from '@trame/api/organization/infrastructure';
import { GetSiteRuleParameters } from '@trame/api/rules/application';
import {
  CheckAdjustments,
  GetCurrentPlanning,
  GetScheduleGeneration,
  ProposeAdjustment,
  ReviewProposals,
} from '@trame/api/scheduling/application';
import { ListContracts, ListEmployees, ListWeekAbsences } from '@trame/api/staff/application';
import { CLOCK } from '@trame/platform/clock';
import { rulesModule, staffModule } from '../../context-modules';
import { scheduleGenerationModule } from '../../scheduling/schedule-generation-context';
import { AdmitDemoRequest } from '../access/admit-demo-request';
import { DemoAccessModule } from '../access/demo-access.module';
import { DEMO_SESSIONS } from '../access/demo-session.controller';
import { ReadAssistantCatalog } from './assistant-catalog';
import { AssistantServerFactory } from './assistant-server.factory';
import { AssistantChanges } from './assistant-changes';
import { AssistantTools } from './assistant-tools';
import { ReadChangeContext } from './change-context';
import { McpController } from './mcp.controller';
import { ReadAssistantConstraints } from './read-assistant-constraints';
import { ReadAssistantContext } from './read-assistant-context';
import { ReadAssistantCoverage } from './read-assistant-coverage';
import { ReadAssistantEmployees } from './read-assistant-employees';
import { ReadAssistantPlanning } from './read-assistant-planning';
import { ReadAssistantProposals } from './read-assistant-proposals';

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
      provide: ReadAssistantProposals,
      inject: [ReviewProposals, GetScheduleGeneration],
      useFactory: (...useCases: ConstructorParameters<typeof ReadAssistantProposals>) =>
        new ReadAssistantProposals(...useCases),
    },
    {
      provide: ReadAssistantPlanning,
      inject: [GetCurrentPlanning, ReadAssistantCatalog, ReadAssistantProposals],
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
      provide: ReadChangeContext,
      inject: [GetCurrentPlanning, ReadAssistantCatalog],
      useFactory: (...useCases: ConstructorParameters<typeof ReadChangeContext>) =>
        new ReadChangeContext(...useCases),
    },
    {
      provide: AssistantChanges,
      inject: [ReadChangeContext, CheckAdjustments, ProposeAdjustment],
      useFactory: (...useCases: ConstructorParameters<typeof AssistantChanges>) =>
        new AssistantChanges(...useCases),
    },
    {
      provide: AssistantTools,
      inject: [
        ReadAssistantContext,
        ReadAssistantPlanning,
        ReadAssistantCoverage,
        ReadAssistantConstraints,
        AssistantChanges,
      ],
      useFactory: (...tools: ConstructorParameters<typeof AssistantTools>) =>
        new AssistantTools(...tools),
    },
    {
      provide: AssistantServerFactory,
      inject: [DEMO_SESSIONS, AdmitDemoRequest, AssistantTools, CLOCK],
      useFactory: (...dependencies: ConstructorParameters<typeof AssistantServerFactory>) =>
        new AssistantServerFactory(...dependencies),
    },
  ],
})
export class AssistantModule {}
