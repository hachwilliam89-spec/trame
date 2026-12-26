import { type IssuedToken, issueSessionToken, sha256Hex } from '../access/session-token';

/** Rend une clé reconnaissable, par une personne comme par un détecteur de secrets. */
const KEY_PREFIX = 'trame_';
const AUTHORIZATION = /^Bearer (trame_[A-Za-z0-9_-]{43})$/i;

export function issueAssistantKey(): IssuedToken {
  const value = `${KEY_PREFIX}${issueSessionToken().value}`;
  return { value, hash: sha256Hex(value) };
}

/** Empreinte de la clé portée par l'en-tête `Authorization`, absente si ce n'en est pas une. */
export function assistantKeyHashOf(authorization: string | undefined): string | undefined {
  const key = AUTHORIZATION.exec(authorization ?? '')?.[1];
  return key === undefined ? undefined : sha256Hex(key);
}
