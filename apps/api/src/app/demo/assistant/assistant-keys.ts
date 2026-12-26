import type { DemoSession } from '../access/demo-sessions';

/** Clés d'assistant enregistrées : une seule par démonstration, connue par son empreinte. */
export interface AssistantKeys {
  /** Remplace la clé de la session, s'il y en avait une : l'ancienne cesse aussitôt de valoir. */
  replace(sessionId: string, keyHash: string, at: Temporal.Instant): Promise<void>;
  /** Sans effet si la session n'a pas de clé. */
  remove(sessionId: string): Promise<void>;
  findSessionByKey(keyHash: string): Promise<DemoSession | undefined>;
}
