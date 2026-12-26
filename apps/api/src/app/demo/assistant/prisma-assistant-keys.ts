import { type Database, instantToDate } from '@trame/api/database';
import type { DemoSession } from '../access/demo-sessions';
import { toDemoSession } from '../access/prisma-demo-sessions';
import type { AssistantKeys } from './assistant-keys';

export class PrismaAssistantKeys implements AssistantKeys {
  constructor(private readonly database: Database) {}

  async replace(sessionId: string, keyHash: string, at: Temporal.Instant): Promise<void> {
    const key = { keyHash, createdAt: instantToDate(at) };
    await this.database.client.demoAssistantKey.upsert({
      where: { sessionId },
      create: { sessionId, ...key },
      update: key,
    });
  }

  async remove(sessionId: string): Promise<void> {
    await this.database.client.demoAssistantKey.deleteMany({ where: { sessionId } });
  }

  async findSessionByKey(keyHash: string): Promise<DemoSession | undefined> {
    const key = await this.database.client.demoAssistantKey.findUnique({
      where: { keyHash },
      include: { session: true },
    });
    return key === null ? undefined : toDemoSession(key.session);
  }
}
