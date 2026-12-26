import { Module } from '@nestjs/common';
import {
  GetSite,
  ListPositions,
  ListShiftTemplates,
  ListSkills,
} from '@trame/api/organization/application';
import { OrganizationModule } from '@trame/api/organization/infrastructure';
import { ListContracts, ListEmployees } from '@trame/api/staff/application';
import { CLOCK } from '@trame/platform/clock';
import { staffModule } from '../../context-modules';
import { AdmitDemoRequest } from '../access/admit-demo-request';
import { DemoAccessModule } from '../access/demo-access.module';
import { DEMO_SESSIONS } from '../access/demo-session.controller';
import { AssistantServerFactory } from './assistant-server.factory';
import { McpController } from './mcp.controller';
import { ReadAssistantContext } from './read-assistant-context';
import { ReadAssistantEmployees } from './read-assistant-employees';

/** Serveur MCP de la démonstration, que lit un assistant autorisé par le visiteur (ADR-0046). */
@Module({
  imports: [DemoAccessModule, OrganizationModule, staffModule],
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
      provide: AssistantServerFactory,
      inject: [DEMO_SESSIONS, AdmitDemoRequest, ReadAssistantContext, CLOCK],
      useFactory: (...dependencies: ConstructorParameters<typeof AssistantServerFactory>) =>
        new AssistantServerFactory(...dependencies),
    },
  ],
})
export class AssistantModule {}
