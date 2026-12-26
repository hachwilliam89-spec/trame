import { invalidRequest } from '@trame/platform/problem-details';
import { z } from 'zod';

/**
 * Un UUID v4 obligatoire, plutôt qu'une clé libre : deux visiteurs qui enverraient la même clé
 * simple partageraient une session.
 */
export function demoKeyOf(key: unknown): string {
  const parsed = z.uuidv4().safeParse(key);
  if (!parsed.success) {
    throw invalidRequest([
      {
        pointer: '#/Idempotency-Key',
        detail: 'Idempotency-Key doit être un UUID version 4.',
        code: 'invalid_idempotency_key',
      },
    ]);
  }
  return parsed.data.toLowerCase();
}
