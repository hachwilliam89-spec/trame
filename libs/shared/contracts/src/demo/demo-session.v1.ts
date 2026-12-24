import { z } from 'zod';

/**
 * Session de démonstration du visiteur : `POST` et `GET /api/v1/demo/session`.
 * Le site et la semaine sont ceux que l'écran Planning ouvre directement. Ni l'organisation ni le
 * jeton n'y figurent : la première est imposée par le serveur, le second reste dans le cookie.
 */
export const demoSessionV1 = z.object({
  siteId: z.uuid(),
  /** Le lundi de la semaine préparée. */
  weekStartsOn: z.iso.date(),
  /** Fin de la démonstration, sans prolongation. */
  expiresAt: z.iso.datetime(),
});

export type DemoSessionV1 = z.infer<typeof demoSessionV1>;
