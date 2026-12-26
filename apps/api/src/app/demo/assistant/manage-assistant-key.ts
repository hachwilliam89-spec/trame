import type { Clock } from '@trame/platform/clock';
import type { DemoSessions } from '../access/demo-sessions';
import { DemoSessionEndedError } from '../access/replace-demo-scenario';
import { issueAssistantKey } from './assistant-key';
import type { AssistantKeys } from './assistant-keys';

export interface CreatedAssistantKey {
  /** Remise une seule fois. */
  value: string;
  expiresAt: Temporal.Instant;
}

/** Le visiteur branche un assistant sur sa démonstration, change sa clé ou la coupe. */
export class ManageAssistantKey {
  constructor(
    private readonly sessions: DemoSessions,
    private readonly keys: AssistantKeys,
    private readonly clock: Clock,
  ) {}

  /** @throws DemoSessionEndedError */
  async create(sessionId: string): Promise<CreatedAssistantKey> {
    const session = await this.sessions.findById(sessionId);
    if (session === undefined) {
      throw new DemoSessionEndedError();
    }
    const key = issueAssistantKey();
    await this.keys.replace(sessionId, key.hash, this.clock.now());
    return { value: key.value, expiresAt: session.expiresAt };
  }

  cut(sessionId: string): Promise<void> {
    return this.keys.remove(sessionId);
  }
}
