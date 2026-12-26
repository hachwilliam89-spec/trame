import type { z } from 'zod';
import { TemporaryFailure, type ModelConnection } from './decision-model';

const TOO_MANY_REQUESTS = 429;
const FIRST_SERVER_ERROR = 500;

/** Envoie une demande et valide la réponse. La clé n'apparaît dans aucune erreur. */
export async function postJson<Schema extends z.ZodType>(
  connection: ModelConnection,
  body: unknown,
  responseSchema: Schema,
): Promise<z.output<Schema>> {
  const { status, text } = await send(connection, body);
  if (status === TOO_MANY_REQUESTS || status >= FIRST_SERVER_ERROR) {
    throw new TemporaryFailure(`Fournisseur indisponible : statut ${status}.`);
  }
  if (status !== 200) throw new Error(`Demande refusée par le fournisseur : statut ${status}.`);

  const parsed = responseSchema.safeParse(parseJson(text));
  if (!parsed.success) throw new Error('Réponse inattendue du fournisseur : format inconnu.');
  return parsed.data;
}

/** Le délai couvre aussi la lecture du corps : une réponse lente ne bloque pas la campagne. */
async function send(
  { url, apiKey, timeoutMs }: ModelConnection,
  body: unknown,
): Promise<{ status: number; text: string }> {
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
      redirect: 'error',
    });
    return { status: response.status, text: await response.text() };
  } catch {
    throw new TemporaryFailure('Fournisseur injoignable ou délai dépassé.');
  }
}

/** Un texte qui n'est pas du JSON devient `undefined`, que le schéma refuse. */
export function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
