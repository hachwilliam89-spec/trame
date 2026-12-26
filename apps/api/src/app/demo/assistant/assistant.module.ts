import { Module } from '@nestjs/common';
import { Database } from '@trame/api/database';
import {
  GetSite,
  ListPositions,
  ListShiftTemplates,
  ListSkills,
} from '@trame/api/organization/application';
import { OrganizationModule } from '@trame/api/organization/infrastructure';
import { ListContracts, ListEmployees } from '@trame/api/staff/application';
import { CLOCK, type Clock } from '@trame/platform/clock';
import { staffModule } from '../../context-modules';
import { AdmitDemoRequest } from '../access/admit-demo-request';
import { DemoAccessModule } from '../access/demo-access.module';
import { DEMO_SESSIONS } from '../access/demo-session.controller';
import type { DemoSessions } from '../access/demo-sessions';
import { AssistantKeyController } from './assistant-key.controller';
import { AssistantServerFactory } from './assistant-server.factory';
import { ManageAssistantKey } from './manage-assistant-key';
import { McpController } from './mcp.controller';
import { PrismaAssistantKeys } from './prisma-assistant-keys';
import { ReadAssistantContext } from './read-assistant-context';
import { ReadAssistantEmployees } from './read-assistant-employees';

/** Assistant du visiteur : sa clé temporaire et le serveur MCP qu'elle ouvre (ADR-0045). */
@Module({
  imports: [DemoAccessModule, OrganizationModule, staffModule],
  controllers: [AssistantKeyController, McpController],
  providers: [
    {
      provide: ManageAssistantKey,
      inject: [DEMO_SESSIONS, Database, CLOCK],
      useFactory: (sessions: DemoSessions, database: Database, clock: Clock) =>
        new ManageAssistantKey(sessions, new PrismaAssistantKeys(database), clock),
    },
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
