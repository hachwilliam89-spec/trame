import { z } from 'zod';

/**
 * Clé temporaire qui branche un assistant sur la démonstration du visiteur :
 * `POST /api/v1/demo/assistant-key`. Elle n'est remise qu'ici : le serveur n'en garde que
 * l'empreinte.
 */
export const assistantKeyV1 = z.object({
  /** Adresse du serveur MCP. La clé s'envoie à part, dans l'en-tête `Authorization`. */
  serverUrl: z.url(),
  key: z.string().regex(/^trame_[A-Za-z0-9_-]{43}$/),
  /** Fin de la démonstration, donc de la clé. */
  expiresAt: z.iso.datetime(),
});

export type AssistantKeyV1 = z.infer<typeof assistantKeyV1>;
