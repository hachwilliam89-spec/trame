import {
  type Database,
  dateToInstant,
  dateToPlainDate,
  instantToDate,
  isUniqueViolation,
  plainDateToDate,
  type Prisma,
} from '@trame/api/database';
import { type DemoSession, type DemoSessions, EntryKeyAlreadyUsedError } from './demo-sessions';

export class PrismaDemoSessions implements DemoSessions {
  constructor(private readonly database: Database) {}

  async findByToken(tokenHash: string): Promise<DemoSession | undefined> {
    const token = await this.database.client.demoSessionToken.findUnique({
      where: { tokenHash },
      include: { session: true },
    });
    return token === null ? undefined : toDemoSession(token.session);
  }

  async findByEntryKey(entryKeyHash: string): Promise<DemoSession | undefined> {
    const session = await this.database.client.demoSession.findUnique({ where: { entryKeyHash } });
    return session === null ? undefined : toDemoSession(session);
  }

  async findByOrganization(organizationId: string): Promise<DemoSession | undefined> {
    const session = await this.database.client.demoSession.findUnique({
      where: { organizationId },
    });
    return session === null ? undefined : toDemoSession(session);
  }

  async add(session: DemoSession, entryKeyHash: string): Promise<void> {
    try {
      await this.database.client.demoSession.create({
        data: {
          id: session.id,
          organizationId: session.organizationId,
          entryKeyHash,
          siteId: session.siteId,
          weekStartsOn: plainDateToDate(session.weekStartsOn),
          createdAt: instantToDate(session.createdAt),
          expiresAt: instantToDate(session.expiresAt),
        },
      });
    } catch (error) {
      // L'identifiant et l'organisation viennent d'être générés : seule la clé peut déjà exister.
      if (isUniqueViolation(error)) {
        throw new EntryKeyAlreadyUsedError();
      }
      throw error;
    }
  }

  async findById(sessionId: string): Promise<DemoSession | undefined> {
    const session = await this.database.client.demoSession.findUnique({ where: { id: sessionId } });
    return session === null ? undefined : toDemoSession(session);
  }

  async wasLastResetWith(sessionId: string, resetKeyHash: string): Promise<boolean> {
    const where = { id: sessionId, lastResetKeyHash: resetKeyHash };
    return (await this.database.client.demoSession.count({ where })) === 1;
  }

  async moveTo(session: DemoSession, resetKeyHash: string): Promise<void> {
    await this.database.client.demoSession.update({
      where: { id: session.id },
      data: {
        organizationId: session.organizationId,
        siteId: session.siteId,
        weekStartsOn: plainDateToDate(session.weekStartsOn),
        lastResetKeyHash: resetKeyHash,
      },
    });
  }

  async addToken(sessionId: string, tokenHash: string): Promise<void> {
    await this.database.client.demoSessionToken.create({ data: { sessionId, tokenHash } });
  }
}

export function toDemoSession(row: Prisma.DemoSessionModel): DemoSession {
  return {
    id: row.id,
    organizationId: row.organizationId,
    siteId: row.siteId,
    weekStartsOn: dateToPlainDate(row.weekStartsOn),
    createdAt: dateToInstant(row.createdAt),
    expiresAt: dateToInstant(row.expiresAt),
  };
}
