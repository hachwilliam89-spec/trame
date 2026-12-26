import { validateEnv } from '@trame/platform/config';
import { envSchema } from './env.schema';

const REQUIRED = {
  ENGINE_URL: 'http://127.0.0.1:8000',
  OIDC_ISSUER_URL: 'http://127.0.0.1:8080/realms/trame',
  OIDC_AUDIENCE: 'trame-api',
  OIDC_JWKS_URL: 'http://127.0.0.1:8080/realms/trame/protocol/openid-connect/certs',
};

describe("environnement de l'API", () => {
  it('applique les valeurs par défaut', () => {
    expect(
      validateEnv(envSchema, { DATABASE_URL: 'postgresql://localhost/trame', ...REQUIRED }),
    ).toEqual({
      NODE_ENV: 'development',
      HOST: '127.0.0.1',
      PORT: 3000,
      LOG_LEVEL: 'info',
      DATABASE_URL: 'postgresql://localhost/trame',
      ...REQUIRED,
      DEMO_GENERATIONS_PER_HOUR: 20,
      DEMO_WRITES_PER_HOUR: 200,
      DEMO_RESETS_PER_HOUR: 5,
      DEMO_ASSISTANT_READS_PER_HOUR: 120,
      DEMO_ASSISTANT_PROPOSALS_PER_HOUR: 20,
      DEMO_MAX_ACTIVE_SESSIONS: 50,
      DEMO_MAX_PENDING_GENERATIONS: 5,
    });
  });

  it('exige une URL PostgreSQL', () => {
    expect(() => validateEnv(envSchema, { ...REQUIRED })).toThrow(/DATABASE_URL/);
    expect(() =>
      validateEnv(envSchema, { DATABASE_URL: 'mysql://localhost/trame', ...REQUIRED }),
    ).toThrow(/DATABASE_URL/);
  });

  it("n'accepte qu'une adresse IP pour l'écoute", () => {
    const databaseUrl = 'postgresql://localhost/trame';

    expect(
      validateEnv(envSchema, { DATABASE_URL: databaseUrl, HOST: '0.0.0.0', ...REQUIRED }),
    ).toMatchObject({
      HOST: '0.0.0.0',
    });
    expect(() =>
      validateEnv(envSchema, { DATABASE_URL: databaseUrl, HOST: 'localhost', ...REQUIRED }),
    ).toThrow(/HOST/);
  });

  it('refuse de démarrer sans le fournisseur d’identité ou sans l’adresse du moteur', () => {
    const databaseUrl = 'postgresql://localhost/trame';

    for (const missing of Object.keys(REQUIRED)) {
      const withoutOne: Record<string, string> = { DATABASE_URL: databaseUrl, ...REQUIRED };
      delete withoutOne[missing];
      expect(() => validateEnv(envSchema, withoutOne), missing).toThrow(new RegExp(missing));
    }
  });

  it('ferme la démonstration par défaut et n’accepte qu’une origine exacte', () => {
    const base = { DATABASE_URL: 'postgresql://localhost/trame', ...REQUIRED };
    const demoOriginOf = (value: string) =>
      validateEnv(envSchema, { ...base, DEMO_ORIGIN: value }).DEMO_ORIGIN;

    expect(validateEnv(envSchema, base).DEMO_ORIGIN).toBeUndefined();
    expect(demoOriginOf('https://demo.test')).toBe('https://demo.test');
    expect(() => demoOriginOf('https://demo.test/')).toThrow(/DEMO_ORIGIN/);
    expect(() => demoOriginOf('https://demo.test/planning')).toThrow(/DEMO_ORIGIN/);
  });
});
