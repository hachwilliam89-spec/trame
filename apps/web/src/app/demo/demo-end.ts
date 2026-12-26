import type { DemoSessionV1 } from '@trame/shared/contracts/demo';

const END_FORMAT = new Intl.DateTimeFormat('fr-FR', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  hour: '2-digit',
  minute: '2-digit',
});

/** `vendredi 25 décembre à 13:31`, dans le fuseau du visiteur. */
export function demoEndLabel(session: DemoSessionV1): string {
  return END_FORMAT.format(new Date(session.expiresAt));
}

const SHORT_END_FORMAT = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long' });

/** `25 décembre`, pour le menu des espaces. */
export function demoEndDay(session: DemoSessionV1): string {
  return SHORT_END_FORMAT.format(new Date(session.expiresAt));
}
