import { createHash, randomBytes } from 'node:crypto';

/** 256 bits d'aléa : le jeton ne se devine pas, et une empreinte simple suffit à le protéger. */
const TOKEN_BYTES = 32;

export interface IssuedToken {
  /** Remis une seule fois, dans le cookie du visiteur. */
  value: string;
  /** Seule trace enregistrée. */
  hash: string;
}

export function issueSessionToken(): IssuedToken {
  const value = randomBytes(TOKEN_BYTES).toString('base64url');
  return { value, hash: sha256Hex(value) };
}

export function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}
