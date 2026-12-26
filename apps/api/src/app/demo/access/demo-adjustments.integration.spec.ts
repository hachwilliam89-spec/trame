import type { PrismaService } from '@trame/api/database';
import { FixedClock } from '@trame/platform/clock';
import {
  type AdjustmentChecksV1,
  problemTypes,
  type ScheduleAssignmentV1,
  schedulingProblemV1,
} from '@trame/shared/contracts';
import { randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { DEMO_TEST_ORIGIN, DemoTestApp, type Visitor } from '../../../testing/demo-app';

const START = '2026-12-24T10:00:00Z';
const ACCEPTED: AdjustmentChecksV1 = {
  checks: [{ verdict: 'FEASIBLE', accepted: true, violations: [], coverage: [] }],
};

interface AdjustableDemo {
  visitor: Visitor;
  draft: string;
  /** La seule affectation du planning enregistré pour ce test. */
  assignment: ScheduleAssignmentV1;
}

/** Tout est réel sauf le moteur, qui accepte tout : ses règles ont leurs propres tests. */
describe('ajustements d’un visiteur, sur PostgreSQL (US-073)', () => {
  let engine: Server;
  let demo: DemoTestApp;
  let prisma: PrismaService;

  beforeAll(async () => {
    engine = createServer((_request, response) => {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify(ACCEPTED));
    });
    await new Promise<void>((resolve) => engine.listen(0, '127.0.0.1', resolve));
    const { port } = engine.address() as AddressInfo;
    demo = await DemoTestApp.start(new FixedClock(START), {
      ENGINE_URL: `http://127.0.0.1:${port}`,
      DEMO_MAX_PENDING_GENERATIONS: '100',
    });
    prisma = demo.prisma;
  }, 120_000);

  afterAll(async () => {
    await demo?.stop();
    engine?.closeAllConnections();
    engine?.close();
  });

  async function newAdjustableDemo(): Promise<AdjustableDemo> {
    const visitor = await demo.newVisitor();
    const { siteId } = visitor.session;
    const generation = await prisma.scheduleGeneration.findFirstOrThrow({ where: { siteId } });
    const problem = schedulingProblemV1.parse(generation.problem);
    const assignment = {
      shiftId: problem.shifts[0]?.id ?? '',
      employeeId: problem.employees[0]?.id ?? '',
    };
    const schedule = { assignments: [assignment], shortfalls: [] };
    await prisma.scheduleGeneration.update({
      where: { id: generation.id },
      data: {
        status: 'SUCCEEDED',
        outcome: {
          result: { status: 'FEASIBLE', schedule },
          checkedRules: ['UN_SEUL_SHIFT'],
          solveSeconds: 0.1,
        },
        finishedAt: new Date(START),
      },
    });
    return { visitor, assignment, draft: `/schedule-generations/${generation.id}/draft` };
  }
  function write(path: string, visitor: Visitor, body: object) {
    return request(demo.app.getHttpServer())
      .post(`/api/v1${path}`)
      .set({
        cookie: visitor.cookie,
        origin: DEMO_TEST_ORIGIN,
        'idempotency-key': randomUUID(),
      })
      .send(body);
  }
  function removal({ assignment }: AdjustableDemo, expectedVersion: number) {
    return { expectedVersion, adjustment: { removed: [assignment], added: [] } };
  }

  it('BDD Retrouver ses ajustements : enregistrés sur le scénario réel, puis relus', async () => {
    const own = await newAdjustableDemo();

    const adjusted = await write(`${own.draft}/adjustments`, own.visitor, removal(own, 0));

    expect(adjusted.status).toBe(200);
    expect(adjusted.body).toMatchObject({ version: 1, schedule: { assignments: [] } });
    const reread = await demo.read(own.draft, own.visitor.cookie).expect(200);
    expect(reread.body).toEqual(adjusted.body);
  });

  it('BDD Démonstrations séparées : introuvable pour un autre visiteur, qui ne change rien', async () => {
    const first = await newAdjustableDemo();
    const second = await newAdjustableDemo();
    await write(`${first.draft}/adjustments`, first.visitor, removal(first, 0)).expect(200);

    await demo.read(first.draft, second.visitor.cookie).expect(404);
    await write(`${first.draft}/abandon`, second.visitor, { expectedVersion: 1 }).expect(404);

    const [ofFirst, ofSecond] = [
      await demo.read(first.draft, first.visitor.cookie),
      await demo.read(second.draft, second.visitor.cookie),
    ];
    expect(ofFirst.body.version).toBe(1);
    expect(ofSecond.body.version).toBe(0);
  });

  it('BDD Scénario modifié depuis le calcul : une absence déclarée bloque l’ajustement', async () => {
    const own = await newAdjustableDemo();
    const { employeeId } = own.assignment;
    await write(`/employees/${employeeId}/absences`, own.visitor, {
      startsAt: `${own.visitor.session.weekStartsOn}T00:00:00+01:00`,
      endsAt: `${own.visitor.session.weekStartsOn}T23:00:00+01:00`,
      reason: 'LEAVE',
    }).expect(201);

    const refused = await write(`${own.draft}/adjustments`, own.visitor, removal(own, 0));

    expect(refused.status).toBe(409);
    expect(refused.body.type).toBe(problemTypes.scenarioChanged);
  });

  it('BDD Relancer le calcul : la confirmation est exigée par l’API', async () => {
    const own = await newAdjustableDemo();
    await write(`${own.draft}/adjustments`, own.visitor, removal(own, 0)).expect(200);
    const { siteId, weekStartsOn } = own.visitor.session;
    const launch = (body: object) =>
      write('/schedule-generations', own.visitor, { siteId, weekStartsOn, ...body });

    const refused = await launch({});
    expect(refused.status).toBe(409);
    expect(refused.body.type).toBe(problemTypes.adjustmentsWouldBeLost);

    await launch({ abandonAdjustments: true }).expect(202);
  });
});
