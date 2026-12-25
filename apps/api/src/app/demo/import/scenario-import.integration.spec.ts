import type { NestExpressApplication } from '@nestjs/platform-express';
import type { PrismaService } from '@trame/api/database';
import { FixedClock } from '@trame/platform/clock';
import type { DemoScenarioImportV1 } from '@trame/shared/contracts';
import request from 'supertest';
import { DEMO_TEST_ORIGIN, DemoTestApp, type Visitor } from '../../../testing/demo-app';
import { countDemoRows } from '../demo-rows';
import { validScenarioImport } from './scenario-import.fixture';

const START = '2026-12-26T10:00:00Z';
const CHECK = '/api/v1/demo/scenario-import/check';
const WRITES_PER_HOUR = 3;

describe('contrôle d’un import par l’API, sur PostgreSQL (US-096)', () => {
  const clock = new FixedClock(START);
  let demo: DemoTestApp;
  let prisma: PrismaService;
  let app: NestExpressApplication;
  let visitor: Visitor;

  beforeAll(async () => {
    demo = await DemoTestApp.start(clock, {
      DEMO_MAX_PENDING_GENERATIONS: '100',
      DEMO_WRITES_PER_HOUR: String(WRITES_PER_HOUR),
    });
    ({ app, prisma } = demo);
  }, 120_000);

  beforeEach(async () => {
    visitor = await demo.newVisitor();
  });

  afterAll(async () => {
    await demo?.stop();
  });

  const check = (scenario: unknown, cookie: string = visitor.cookie) =>
    request(app.getHttpServer())
      .post(CHECK)
      .set({ cookie, origin: DEMO_TEST_ORIGIN })
      .send(scenario as object);

  it('Import réussi : rend le résumé, et le scénario actuel ne change pas', async () => {
    const { organizationId } = await prisma.site.findFirstOrThrow({
      where: { id: visitor.session.siteId },
    });
    const rowsBefore = await countDemoRows(prisma, organizationId);
    const sitesBefore = await prisma.site.count();

    const response = await check(validScenarioImport()).expect(200);

    expect(response.body).toEqual({
      summary: { employeeCount: 2, positionCount: 2, shiftTemplateCount: 2, requiredPlaceCount: 4 },
      warnings: [],
    });
    expect(await countDemoRows(prisma, organizationId)).toEqual(rowsBefore);
    expect(await prisma.site.count()).toBe(sitesBefore);
    await demo.read(`/sites/${visitor.session.siteId}`, visitor.cookie).expect(200);
  });

  it('Toutes les erreurs d’un même contrôle sont rendues ensemble', async () => {
    const scenario = validScenarioImport();
    scenario.employees.push({ code: 'S01', weeklyMinutesMin: 0, weeklyMinutesMax: 2100 });
    Object.assign(scenario.needs[1] ?? {}, { position: 'Caristes' });

    const response = await check(scenario).expect(400);

    expect(response.headers['content-type']).toMatch(/^application\/problem\+json/);
    expect((response.body as { errors: unknown }).errors).toEqual([
      {
        pointer: '#/employees/2/code',
        detail: 'Cette ligne existe déjà : gardez-en une seule.',
        code: 'duplicate',
      },
      {
        pointer: '#/needs/1/position',
        detail: '« Caristes » n’existe pas dans les postes.',
        code: 'unknown_reference',
      },
    ]);
  });

  it.each<[string, (scenario: DemoScenarioImportV1) => void, string]>([
    [
      'un nom',
      ({ employees }) => Object.assign(employees[0] ?? {}, { code: 'Julie Martin' }),
      '#/employees/0/code',
    ],
    ['un champ inconnu', (scenario) => Object.assign(scenario, { organizationId: 'x' }), '#/'],
    [
      '41 salariés',
      (scenario) => Object.assign(scenario, { employees: employeesOf(41) }),
      '#/employees',
    ],
  ])('Données envoyées sans passer par l’écran : refuse %s', async (_label, change, pointer) => {
    const scenario = validScenarioImport();
    change(scenario);

    const response = await check(scenario).expect(400);

    const { errors } = response.body as { errors: { pointer: string }[] };
    expect(errors.map((error) => error.pointer)).toContain(pointer);
  });

  it('accepte le plus grand import permis, sous la limite de taille des requêtes', async () => {
    const response = await check(largestScenarioImport()).expect(200);

    expect(response.body).toMatchObject({ summary: { employeeCount: 40, positionCount: 10 } });
  });

  it('compte un contrôle dans le quota d’écritures du visiteur', async () => {
    for (let attempt = 0; attempt < WRITES_PER_HOUR; attempt += 1) {
      await check(validScenarioImport()).expect(200);
    }

    const refused = await check(validScenarioImport()).expect(429);

    expect(Number(refused.headers['retry-after'])).toBeGreaterThan(0);
  });

  it('refuse une demande sans session de démonstration, ou venue d’un autre site', async () => {
    await check(validScenarioImport(), '').expect(401);
    await request(app.getHttpServer())
      .post(CHECK)
      .set({ cookie: visitor.cookie, origin: 'https://autre.test' })
      .send(validScenarioImport())
      .expect(403);
  });
});

function employeesOf(count: number): DemoScenarioImportV1['employees'] {
  return Array.from({ length: count }, (_, index) => ({
    code: `ABC${String(1000 + index)}`,
    weeklyMinutesMin: 1680,
    weeklyMinutesMax: 2100,
  }));
}

/** Toutes les tables pleines, avec les noms les plus longs que le contrat accepte. */
function largestScenarioImport(): DemoScenarioImportV1 {
  const longName = (prefix: string, index: number, length: number) =>
    `${prefix}${String(index)} `.padEnd(length, 'x');
  const employees = employeesOf(40);
  const skills = Array.from({ length: 5 }, (_, index) => longName('Compétence', index, 100));
  const positions = Array.from({ length: 10 }, (_, index) => ({
    name: longName('Poste', index, 100),
    requiredSkills: skills,
  }));
  const shiftTemplates = Array.from({ length: 6 }, (_, index) => ({
    label: longName('Créneau', index, 50),
    startTime: '06:00',
    endTime: '13:20',
    break: { startTime: '10:00', durationMinutes: 20 },
  }));
  const weekdays = [
    'monday',
    'tuesday',
    'wednesday',
    'thursday',
    'friday',
    'saturday',
    'sunday',
  ] as const;
  return {
    templateVersion: 1,
    positions,
    shiftTemplates,
    employees,
    qualifications: employees.flatMap(({ code }) =>
      skills.map((skill) => ({ employeeCode: code, skill, expiresOn: '2028-06-30' })),
    ),
    needs: positions.flatMap(({ name }) =>
      shiftTemplates.map(({ label }) => ({
        shiftTemplate: label,
        position: name,
        requiredCounts: {
          monday: 999,
          tuesday: 999,
          wednesday: 999,
          thursday: 999,
          friday: 999,
          saturday: 999,
          sunday: 999,
        },
      })),
    ),
    absences: employees.flatMap(({ code }) =>
      weekdays.map((weekday) => ({ employeeCode: code, weekday })),
    ),
  };
}
