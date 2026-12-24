import type { Clock } from '@trame/platform/clock';
import type { Request, Response } from 'express';
import type { DemoSession } from './demo-sessions';

/**
 * Le préfixe `__Host-` fait refuser par le navigateur un cookie sans `Secure`, avec un `Domain` ou
 * hors de `/` : un sous-domaine voisin ne peut pas en poser un à notre place.
 */
export const DEMO_SESSION_COOKIE = '__Host-trame-demo';

/** 32 octets en base64url. */
const TOKEN_FORMAT = /^[A-Za-z0-9_-]{43}$/;

export function readSessionCookie(request: Request): string | undefined {
  const cookies = request.headers.cookie?.split(';') ?? [];
  const prefix = `${DEMO_SESSION_COOKIE}=`;
  const value = cookies
    .map((cookie) => cookie.trim())
    .find((cookie) => cookie.startsWith(prefix))
    ?.slice(prefix.length);
  return value !== undefined && TOKEN_FORMAT.test(value) ? value : undefined;
}

/** Le cookie disparaît avec la session ; le serveur vérifie de toute façon l'échéance. */
export function writeSessionCookie(
  response: Response,
  token: string,
  session: DemoSession,
  clock: Clock,
): void {
  response.cookie(DEMO_SESSION_COOKIE, token, {
    httpOnly: true,
    secure: true,
    sameSite: 'strict',
    path: '/',
    maxAge: session.expiresAt.epochMilliseconds - clock.now().epochMilliseconds,
  });
}
