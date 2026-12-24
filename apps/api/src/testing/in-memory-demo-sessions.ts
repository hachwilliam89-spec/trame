import {
  type DemoSession,
  type DemoSessions,
  EntryKeyAlreadyUsedError,
} from '../app/demo/access/demo-sessions';

/** Doublure de test : mêmes règles que la base, sans transaction. */
export class InMemoryDemoSessions implements DemoSessions {
  private readonly byId = new Map<string, DemoSession>();
  private readonly idByEntryKey = new Map<string, string>();
  private readonly idByToken = new Map<string, string>();
  private readonly lastResetKeyById = new Map<string, string>();

  findByToken(tokenHash: string): Promise<DemoSession | undefined> {
    return Promise.resolve(this.byId.get(this.idByToken.get(tokenHash) ?? ''));
  }

  findByEntryKey(entryKeyHash: string): Promise<DemoSession | undefined> {
    return Promise.resolve(this.byId.get(this.idByEntryKey.get(entryKeyHash) ?? ''));
  }

  findByOrganization(organizationId: string): Promise<DemoSession | undefined> {
    return Promise.resolve(this.all().find((session) => session.organizationId === organizationId));
  }

  add(session: DemoSession, entryKeyHash: string): Promise<void> {
    if (this.idByEntryKey.has(entryKeyHash)) {
      return Promise.reject(new EntryKeyAlreadyUsedError());
    }
    this.byId.set(session.id, session);
    this.idByEntryKey.set(entryKeyHash, session.id);
    return Promise.resolve();
  }

  findById(sessionId: string): Promise<DemoSession | undefined> {
    return Promise.resolve(this.byId.get(sessionId));
  }

  wasLastResetWith(sessionId: string, resetKeyHash: string): Promise<boolean> {
    return Promise.resolve(this.lastResetKeyById.get(sessionId) === resetKeyHash);
  }

  moveTo(session: DemoSession, resetKeyHash: string): Promise<void> {
    this.byId.set(session.id, session);
    this.lastResetKeyById.set(session.id, resetKeyHash);
    return Promise.resolve();
  }

  addToken(sessionId: string, tokenHash: string): Promise<void> {
    this.idByToken.set(tokenHash, sessionId);
    return Promise.resolve();
  }

  all(): DemoSession[] {
    return [...this.byId.values()];
  }
}
