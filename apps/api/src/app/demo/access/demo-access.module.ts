import { Module } from '@nestjs/common';
import { Database, PrismaService } from '@trame/api/database';
import { CLOCK, type Clock } from '@trame/platform/clock';
import { ID_GENERATOR, type IdGenerator } from '@trame/platform/ids';
import { DEMO_SESSIONS, DemoSessionController } from './demo-session.controller';
import type { DemoSessions } from './demo-sessions';
import { EnterDemo } from './enter-demo';
import { PrismaDemoEntryUnitOfWork } from './prisma-demo-entry-unit-of-work';
import { PrismaDemoSessions } from './prisma-demo-sessions';

@Module({
  controllers: [DemoSessionController],
  providers: [
    {
      provide: DEMO_SESSIONS,
      inject: [Database],
      useFactory: (database: Database) => new PrismaDemoSessions(database),
    },
    {
      provide: EnterDemo,
      inject: [DEMO_SESSIONS, PrismaService, CLOCK, ID_GENERATOR],
      useFactory: (sessions: DemoSessions, prisma: PrismaService, clock: Clock, ids: IdGenerator) =>
        new EnterDemo(sessions, new PrismaDemoEntryUnitOfWork(prisma, clock, ids), clock, ids),
    },
  ],
})
export class DemoAccessModule {}
