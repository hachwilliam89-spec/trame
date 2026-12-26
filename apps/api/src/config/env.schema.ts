import { z } from 'zod';

/** Au moins 1 : pour fermer la démonstration, on retire `DEMO_ORIGIN`. */
const demoLimit = (value: number) => z.coerce.number().int().min(1).max(10_000).default(value);

/** Environnement de l'API, validé au démarrage (`@trame/platform/config`). */
export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  // Une adresse IP, jamais un nom : l'écoute reste explicite. `127.0.0.1` garde l'API sur le poste ;
  // un conteneur passe `0.0.0.0` pour être joignable par le proxy (US-005).
  HOST: z.union([z.ipv4(), z.ipv6()]).default('127.0.0.1'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  // Fournisseur d'identité (Keycloak, US-020). Sans défaut : une API qui ne saurait pas vérifier
  // les jetons ne doit pas démarrer. Le JWKS est configuré ici, jamais lu dans un jeton.
  OIDC_ISSUER_URL: z.url(),
  OIDC_AUDIENCE: z.string().min(1),
  OIDC_JWKS_URL: z.url(),
  // Moteur, joint en HTTP pour vérifier un ajustement (US-070). Sans défaut : une adresse oubliée ne
  // se verrait qu'au premier ajustement. Il peut être arrêté sans empêcher l'API de démarrer.
  ENGINE_URL: z.url({ protocol: /^https?$/ }),
  // Origine publique du front, d'où les visiteurs entrent en démonstration (ADR-0039). Absente, la
  // démonstration est fermée. Exacte, telle que le navigateur l'envoie dans `Origin`.
  DEMO_ORIGIN: z
    .url({ protocol: /^https?$/ })
    .refine(
      (value) => new URL(value).origin === value,
      "Une origine seule, sans chemin ni '/' final.",
    )
    .optional(),
  // Limites de la démonstration, validées avec US-021 ; à ajuster après mesure sur le staging.
  DEMO_GENERATIONS_PER_HOUR: demoLimit(20),
  DEMO_WRITES_PER_HOUR: demoLimit(200),
  DEMO_RESETS_PER_HOUR: demoLimit(5),
  DEMO_ASSISTANT_READS_PER_HOUR: demoLimit(120),
  DEMO_ASSISTANT_PROPOSALS_PER_HOUR: demoLimit(20),
  DEMO_MAX_ACTIVE_SESSIONS: demoLimit(50),
  DEMO_MAX_PENDING_GENERATIONS: demoLimit(5),
});

export type Env = z.output<typeof envSchema>;
