import type { PrismaService } from '@trame/api/database';
import { FixedClock } from '@trame/platform/clock';
import {
  type DemoScenarioImportV1,
  type DemoSessionV1,
  problemTypes,
} from '@trame/shared/contracts';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { DEMO_TEST_ORIGIN, DemoTestApp, type Visitor } from '../../../testing/demo-app';
import { PurgeDemos } from '../access/purge-demos';
import { largestScenarioImport, validScenarioImport } from './scenario-import.fixture';

/** Samedi 26 décembre 2026 : la semaine importée commence le lundi 28. */
const START = '2026-12-26T10:00:00Z';
const REPLACEMENTS_PER_HOUR = 2;

interface ImportedProblem {
  employees: { id: string }[];
  shifts: { requiredCount: number }[];
}

describe('import d’une équipe par l’API, sur PostgreSQL (US-096)', () => {
  const clock = new FixedClock(START);
  let demo: DemoTestApp;
  let prisma: PrismaService;
  let visitor: Visitor;

  beforeAll(async () => {
    demo = await DemoTestApp.start(clock, {
      DEMO_MAX_PENDING_GENERATIONS: '100',
      DEMO_RESETS_PER_HOUR: String(REPLACEMENTS_PER_HOUR),
      DEMO_WRITES_PER_HOUR: '1',
    });
    prisma = demo.prisma;
  }, 120_000);

  beforeEach(async () => {
    clock.set(START);
    visitor = await demo.newVisitor();
  });

  afterAll(async () => {
    await demo?.stop();
  });

  function post(path: string, { cookie }: Visitor, key: string) {
    return request(demo.app.getHttpServer())
      .post(`/api/v1/demo${path}`)
      .set({ cookie, origin: DEMO_TEST_ORIGIN, 'idempotency-key': key });
  }

  function importScenario(
    scenario: DemoScenarioImportV1 = validScenarioImport(),
    from: Visitor = visitor,
    key: string = randomUUID(),
  ) {
    return post('/scenario-import', from, key).send(scenario);
  }

  async function organizationOf({ siteId }: DemoSessionV1): Promise<string> {
    const site = await prisma.site.findUniqueOrThrow({ where: { id: siteId } });
    return site.organizationId;
  }

  it('Import réussi : l’entrepôt contient les données du fichier, et son calcul est demandé', async () => {
    const { body } = await importScenario().expect(200);

    const session = body as DemoSessionV1;
    expect(session).toEqual({
      siteId: expect.any(String) as string,
      weekStartsOn: '2026-12-28',
      expiresAt: visitor.session.expiresAt,
    });
    expect(session.siteId).not.toBe(visitor.session.siteId);
    const where = { organizationId: await organizationOf(session) };
    const employees = await prisma.employee.findMany({ where, orderBy: { lastName: 'asc' } });
    expect(employees.map(({ firstName, lastName }) => `${firstName} ${lastName}`)).toEqual([
      'Salarié S01',
      'Salarié S02',
    ]);
    const positions = await prisma.position.findMany({ where, orderBy: { name: 'asc' } });
    expect(positions.map(({ name }) => name)).toEqual(['Cariste', 'Contrôleur qualité']);
    const generation = await prisma.scheduleGeneration.findFirstOrThrow({ where });
    expect(generation.status).toBe('QUEUED');
    const problem = generation.problem as unknown as ImportedProblem;
    expect(problem.employees).toHaveLength(2);
    expect(problem.shifts.reduce((total, shift) => total + shift.requiredCount, 0)).toBe(4);
  });

  it('Absence sans motif : le jour entier est absent, à l’heure du site, sous « autre »', async () => {
    const { body } = await importScenario().expect(200);

    const where = { organizationId: await organizationOf(body as DemoSessionV1) };
    const absences = await prisma.absence.findMany({ where, include: { employee: true } });

    expect(absences).toHaveLength(1);
    expect(absences[0]).toMatchObject({
      startsAt: new Date('2026-12-29T23:00:00Z'),
      endsAt: new Date('2026-12-30T23:00:00Z'),
      reason: 'OTHER',
      employee: { lastName: 'S02' },
    });
  });

  it('Confirmation envoyée deux fois : un seul entrepôt, un seul import compté', async () => {
    const key = randomUUID();
    const sites = await prisma.site.count();

    const responses = await Promise.all([
      importScenario(validScenarioImport(), visitor, key),
      importScenario(validScenarioImport(), visitor, key),
    ]);

    expect(responses.map(({ status }) => status)).toEqual([200, 200]);
    expect(responses[1]?.body).toEqual(responses[0]?.body);
    expect(await prisma.site.count()).toBe(sites + 1);
    await importScenario().expect(200);
    await importScenario().expect(429);
  });

  it('Limite horaire : partagée avec le retour au scénario initial, sans rien changer', async () => {
    await post('/session/reset', visitor, randomUUID()).expect(200);
    clock.advance({ minutes: 20 });
    const { body } = await importScenario().expect(200);

    const refused = await importScenario().expect(429);

    expect(refused.body).toMatchObject({ type: problemTypes.demoQuotaExceeded });
    expect(refused.headers['retry-after']).toBe(String(40 * 60));
    const { siteId } = body as DemoSessionV1;
    await demo.read(`/sites/${siteId}`, visitor.cookie).expect(200);
  });

  it('Import interrompu : le visiteur garde son scénario en entier, et peut réessayer', async () => {
    const sites = await prisma.site.count();
    const employees = await prisma.employee.count();
    await prisma.$executeRaw`ALTER TABLE staff.absences RENAME TO absences_indisponibles`;

    const failed = await importScenario();
    await prisma.$executeRaw`ALTER TABLE staff.absences_indisponibles RENAME TO absences`;

    expect(failed.status).toBe(500);
    expect(await prisma.site.count()).toBe(sites);
    expect(await prisma.employee.count()).toBe(employees);
    await demo.read(`/sites/${visitor.session.siteId}`, visitor.cookie).expect(200);
    await importScenario().expect(200);
  });

  it('Données envoyées sans passer par l’écran : refusées sans rien enregistrer', async () => {
    const withName = validScenarioImport();
    Object.assign(withName.employees[0] ?? {}, { code: 'Julie Martin' });
    const withUnknownPosition = validScenarioImport();
    Object.assign(withUnknownPosition.needs[0] ?? {}, { position: 'Caristes' });
    const sites = await prisma.site.count();
    const replacements = await prisma.demoUsage.count({ where: { kind: 'RESET' } });

    for (const scenario of [withName, withUnknownPosition]) {
      const refused = await importScenario(scenario).expect(400);
      expect(refused.headers['content-type']).toMatch(/^application\/problem\+json/);
    }

    expect(await prisma.site.count()).toBe(sites);
    expect(await prisma.demoUsage.count({ where: { kind: 'RESET' } })).toBe(replacements);
  });

  it('exige une clé d’idempotence', async () => {
    const refused = await importScenario(validScenarioImport(), visitor, 'cle-simple').expect(400);

    expect(refused.body).toMatchObject({ errors: [{ code: 'invalid_idempotency_key' }] });
  });

  it('Isolation de deux visiteurs : chacun garde son scénario', async () => {
    const other = await demo.newVisitor();

    const { body } = await importScenario().expect(200);

    const { siteId } = body as DemoSessionV1;
    await demo.read(`/sites/${siteId}`, other.cookie).expect(404);
    await demo.read(`/employees?siteId=${siteId}`, other.cookie).expect(404);
    await demo.read(`/sites/${other.session.siteId}`, other.cookie).expect(200);
  });

  it('Retour au scénario initial : l’équipe importée n’est plus accessible, puis est effacée', async () => {
    const imported = (await importScenario().expect(200)).body as DemoSessionV1;
    const importedOrganization = { organizationId: await organizationOf(imported) };

    const { body } = await post('/session/reset', visitor, randomUUID()).expect(200);

    const { siteId } = body as DemoSessionV1;
    await demo.read(`/sites/${imported.siteId}`, visitor.cookie).expect(404);
    const employees = await prisma.employee.count({ where: { siteId } });
    expect(employees).toBe(12);
    clock.advance({ minutes: 5 });
    await demo.app.get(PurgeDemos).execute();
    expect(await prisma.employee.count({ where: importedOrganization })).toBe(0);
    expect(await prisma.absence.count({ where: importedOrganization })).toBe(0);
  });

  it('enregistre le plus grand import permis', async () => {
    const { body } = await importScenario(largestScenarioImport()).expect(200);

    const where = { organizationId: await organizationOf(body as DemoSessionV1) };
    expect(await prisma.employee.count({ where })).toBe(40);
    expect(await prisma.absence.count({ where })).toBe(280);
  }, 40_000);
});
