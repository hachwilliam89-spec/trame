import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { PrismaService } from '@trame/api/database';
import { type TestDatabase, startTestDatabase } from '@trame/api/database/testing';
import { CLOCK, type FixedClock } from '@trame/platform/clock';
import type { DemoSessionV1 } from '@trame/shared/contracts';
import { randomUUID } from 'node:crypto';
import request from 'supertest';

export const DEMO_TEST_ORIGIN = 'https://demo.test';
export const DEMO_ENTRY = '/api/v1/demo/session';

export interface Visitor {
  cookie: string;
  session: DemoSessionV1;
}

/** L'API complète, démonstration ouverte, sur un PostgreSQL neuf et une horloge figée. */
export class DemoTestApp {
  private constructor(
    readonly app: NestExpressApplication,
    readonly prisma: PrismaService,
    private readonly database: TestDatabase,
  ) {}

  /** L'environnement est lu à l'import d'AppModule, d'où son import après le démarrage de la base. */
  static async start(clock: FixedClock, limits: Record<string, string> = {}): Promise<DemoTestApp> {
    const database = await startTestDatabase();
    Object.assign(process.env, {
      DATABASE_URL: database.url,
      LOG_LEVEL: 'silent',
      OIDC_ISSUER_URL: 'https://idp.test/realms/trame',
      OIDC_AUDIENCE: 'trame-api',
      OIDC_JWKS_URL: 'https://idp.test/realms/trame/certs',
      ENGINE_URL: 'http://engine.test:8000',
      DEMO_ORIGIN: DEMO_TEST_ORIGIN,
      ...limits,
    });
    const { AppModule } = await import('../app/app.module');
    const { configureApp } = await import('../app/configure-app');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(CLOCK)
      .useValue(clock)
      .compile();
    const app = moduleRef.createNestApplication<NestExpressApplication>({ logger: false });
    configureApp(app);
    await app.init();
    return new DemoTestApp(app, app.get(PrismaService), database);
  }

  async stop(): Promise<void> {
    await this.app.close();
    await this.database.stop();
  }

  enter(key: string = randomUUID(), headers: Record<string, string> = {}): request.Test {
    return request(this.app.getHttpServer())
      .post(DEMO_ENTRY)
      .set({ origin: DEMO_TEST_ORIGIN, 'idempotency-key': key, ...headers });
  }

  async newVisitor(): Promise<Visitor> {
    const response = await this.enter().expect(200);
    return { cookie: cookieOf(response), session: response.body as DemoSessionV1 };
  }

  read(path: string, cookie: string): request.Test {
    return request(this.app.getHttpServer()).get(`/api/v1${path}`).set({ cookie });
  }
}

export function cookieOf(response: request.Response): string {
  return String(response.headers['set-cookie']).split(';')[0] ?? '';
}
