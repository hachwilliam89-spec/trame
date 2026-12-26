import type { NestExpressApplication } from '@nestjs/platform-express';
import type { PrismaService } from '@trame/api/database';
import { FixedClock } from '@trame/platform/clock';
import {
  type AdjustmentProposalsV1,
  adjustmentProposalsV1,
  type AdjustmentViolationV1,
  assistantChangeProposalV1,
  type AssistantPlanningV1,
  assistantPlanningV1,
  problemTypes,
  scheduleDraftV1,
  schedulingProblemV1,
} from '@trame/shared/contracts';
import request from 'supertest';
import { type AssistedDemo, AssistedDemos } from '../../../testing/assisted-demos';
import { DEMO_TEST_ORIGIN, DemoTestApp } from '../../../testing/demo-app';
import { EngineStub } from '../../../testing/engine-stub';

const START = '2026-12-24T10:00:00Z';
const TUESDAY = '2026-12-29';
const PROPOSALS_PER_HOUR = 7;
const HTTP_UNAVAILABLE = 503;

type Assignment = NonNullable<AssistantPlanningV1['planning']>['assignments'][number];

describe('changement proposé par un assistant, sur PostgreSQL (#168)', () => {
  const clock = new FixedClock(START);
  let engine: EngineStub;
  let demo: DemoTestApp;
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let demos: AssistedDemos;

  beforeAll(async () => {
    engine = await EngineStub.start();
    demo = await DemoTestApp.start(clock, {
      DEMO_MAX_PENDING_GENERATIONS: '100',
      DEMO_ASSISTANT_PROPOSALS_PER_HOUR: String(PROPOSALS_PER_HOUR),
      ENGINE_URL: engine.url,
    });
    ({ app, prisma } = demo);
    demos = new AssistedDemos(demo);
  }, 120_000);

  beforeEach(() => {
    clock.set(START);
    engine.reset();
  });

  afterAll(async () => {
    await demo?.stop();
    await engine?.stop();
  });

  async function propose(assisted: AssistedDemo, change: object) {
    return assistantChangeProposalV1.parse(await demos.read(assisted, 'propose_change', change));
  }

  async function refusalOf(assisted: AssistedDemo, change: object): Promise<string> {
    const { result } = await demos.callTool(assisted, 'propose_change', change);
    expect(result?.isError).toBe(true);
    return result?.content?.[0]?.text ?? '';
  }

  async function readPlanning(assisted: AssistedDemo): Promise<AssistantPlanningV1> {
    return assistantPlanningV1.parse(await demos.read(assisted, 'read_planning', {}));
  }

  async function tuesdayAssignments(assisted: AssistedDemo): Promise<Assignment[]> {
    const { planning } = await readPlanning(assisted);
    return (planning?.assignments ?? []).filter(({ date }) => date === TUESDAY);
  }

  async function removals(assisted: AssistedDemo, count: number) {
    const assignments = await tuesdayAssignments(assisted);
    return assignments.slice(0, count).map(removalOf);
  }

  async function oneRemoval(assisted: AssistedDemo) {
    const [removal] = await removals(assisted, 1);
    if (removal === undefined) throw new Error('Aucune affectation le mardi.');
    return removal;
  }

  async function visibleTo({ visitor }: AssistedDemo): Promise<AdjustmentProposalsV1['proposals']> {
    const { id } = await demos.firstGeneration(visitor);
    const path = `/schedule-generations/${id}/proposals`;
    const response = await demo.read(path, visitor.cookie).expect(200);
    return adjustmentProposalsV1.parse(response.body).proposals;
  }

  function decide(
    { visitor }: AssistedDemo,
    proposalId: string,
    decision: 'apply' | 'dismiss',
    body: object = {},
  ): request.Test {
    return request(app.getHttpServer())
      .post(`/api/v1/adjustment-proposals/${proposalId}/${decision}`)
      .set({ cookie: visitor.cookie, origin: DEMO_TEST_ORIGIN })
      .send(body);
  }

  async function contractMinimumMissed(assisted: AssistedDemo): Promise<AdjustmentViolationV1> {
    const { problem } = await demos.firstGeneration(assisted.visitor);
    return {
      ruleId: 'VOLUME_CONTRACTUEL',
      employeeId: schedulingProblemV1.parse(problem).employees[0]?.id ?? '',
      shiftIds: [],
      blocking: false,
      measure: { measuredMinutes: 1260, limitMinutes: 1680 },
      missingSkills: [],
    };
  }

  it('Proposer un changement : le visiteur le voit, et le planning n’a pas changé', async () => {
    const assisted = await demos.calculated();
    const before = await readPlanning(assisted);

    const answer = await propose(assisted, await oneRemoval(assisted));

    expect(answer).toMatchObject({ isProposed: true, isAllowed: true, findings: [] });
    expect(await visibleTo(assisted)).toMatchObject([{ status: 'PENDING' }]);
    const after = await readPlanning(assisted);
    expect(after.planning).toEqual(before.planning);
    expect(after.proposals).toMatchObject([{ state: 'PENDING' }]);
  });

  it('Proposer un changement interdit : aucune proposition, et la règle est donnée', async () => {
    const assisted = await demos.calculated();
    const missed = await contractMinimumMissed(assisted);
    engine.answerWith({ accepted: false, violations: [{ ...missed, blocking: true }] });

    const answer = await propose(assisted, await oneRemoval(assisted));

    expect(answer).toMatchObject({
      isProposed: false,
      isAllowed: false,
      findings: [{ ruleId: 'VOLUME_CONTRACTUEL', isBlocking: true }],
    });
    expect(await visibleTo(assisted)).toEqual([]);
  });

  it('Appliquer : le visiteur décide, puis l’assistant l’apprend à sa prochaine lecture', async () => {
    const assisted = await demos.calculated();
    const change = await oneRemoval(assisted);
    await propose(assisted, change);
    const [proposal] = await visibleTo(assisted);
    const checks = engine.requests.length;

    const response = await decide(assisted, proposal?.id ?? '', 'apply', {
      expectedVersion: 0,
    }).expect(200);

    expect(scheduleDraftV1.parse(response.body)).toMatchObject({ version: 1, canUndo: true });
    expect(engine.requests.length).toBeGreaterThan(checks);
    expect(await visibleTo(assisted)).toEqual([]);
    const { planning, proposals } = await readPlanning(assisted);
    expect(planning?.manualAdjustmentCount).toBe(1);
    expect(proposals).toMatchObject([{ state: 'APPLIED', ...change }]);
  });

  it('Refuser : la proposition disparaît, et l’assistant l’apprend', async () => {
    const assisted = await demos.calculated();
    await propose(assisted, await oneRemoval(assisted));
    const [proposal] = await visibleTo(assisted);

    await decide(assisted, proposal?.id ?? '', 'dismiss').expect(204);

    expect(await visibleTo(assisted)).toEqual([]);
    const { planning, proposals } = await readPlanning(assisted);
    expect(planning?.manualAdjustmentCount).toBe(0);
    expect(proposals).toMatchObject([{ state: 'REFUSED' }]);
  });

  it('Heures à compléter : proposées quand même, et signalées des deux côtés', async () => {
    const assisted = await demos.calculated();
    engine.answerWith({ violations: [await contractMinimumMissed(assisted)] });

    const answer = await propose(assisted, await oneRemoval(assisted));

    expect(answer).toMatchObject({ isProposed: true, findings: [{ isBlocking: false }] });
    expect(await visibleTo(assisted)).toMatchObject([
      { check: { violations: [{ blocking: false }] } },
    ]);
  });

  it('Proposition dépassée : le visiteur ajuste le créneau, elle ne s’applique plus', async () => {
    const assisted = await demos.calculated();
    await propose(assisted, await oneRemoval(assisted));
    const [proposal] = await visibleTo(assisted);
    const { id } = await demos.firstGeneration(assisted.visitor);
    await request(app.getHttpServer())
      .post(`/api/v1/schedule-generations/${id}/draft/adjustments`)
      .set({ cookie: assisted.visitor.cookie, origin: DEMO_TEST_ORIGIN })
      .send({ expectedVersion: 0, adjustment: proposal?.adjustment })
      .expect(200);

    const response = await decide(assisted, proposal?.id ?? '', 'apply', { expectedVersion: 1 });

    expect(response.status).toBe(409);
    expect(response.body.type).toBe(problemTypes.proposalOutdated);
    expect(await visibleTo(assisted)).toMatchObject([{ status: 'OUTDATED', check: null }]);
    expect((await readPlanning(assisted)).proposals).toMatchObject([{ state: 'OUTDATED' }]);
  });

  it('Une consigne ne remplace pas l’accord : l’assistant ne peut pas décider lui-même', async () => {
    const assisted = await demos.calculated();
    await propose(assisted, await oneRemoval(assisted));
    const [proposal] = await visibleTo(assisted);

    const attempt = await request(app.getHttpServer())
      .post(`/api/v1/adjustment-proposals/${proposal?.id ?? ''}/apply`)
      .set({ authorization: `Bearer ${assisted.token}` })
      .send({ expectedVersion: 0 });
    const { result } = await demos.callTool(assisted, 'propose_change', {
      ...(await oneRemoval(assisted)),
      apply: true,
    });

    expect(attempt.status).toBe(401);
    expect(result?.structuredContent).toBeUndefined();
    expect(await visibleTo(assisted)).toMatchObject([{ status: 'PENDING' }]);
  });

  it('Accès en lecture seule : refusé, avec une invitation à autoriser de nouveau', async () => {
    const assisted = await demos.calculated({ scope: 'demo:read' });
    const change = await oneRemoval(assisted);

    expect(await refusalOf(assisted, change)).toContain('autoris');
    expect(await visibleTo(assisted)).toEqual([]);
    expect(await demos.read(assisted, 'check_change', change)).toMatchObject({ isAllowed: true });
  });

  it('Trop de propositions : la sixième attend un choix, la limite horaire ensuite', async () => {
    const assisted = await demos.calculated();
    const changes = await removals(assisted, 6);
    for (const change of changes.slice(0, 5)) {
      expect(await propose(assisted, change)).toMatchObject({ isProposed: true });
    }
    const sixth = changes[5] ?? {};

    expect(await refusalOf(assisted, sixth)).toContain('5 propositions');
    const [oldest] = await visibleTo(assisted);
    await decide(assisted, oldest?.id ?? '', 'dismiss').expect(204);
    expect(await propose(assisted, sixth)).toMatchObject({ isProposed: true });
    expect(await refusalOf(assisted, sixth)).toContain('en une heure');
  });

  it('Démonstrations séparées : l’autre visiteur ne voit rien et ne décide de rien', async () => {
    const first = await demos.calculated();
    const second = await demos.calculated();
    await propose(first, await oneRemoval(first));
    const [proposal] = await visibleTo(first);

    expect(await visibleTo(second)).toEqual([]);
    const id = proposal?.id ?? '';
    await decide(second, id, 'apply', { expectedVersion: 0 }).expect(404);
    await decide(second, id, 'dismiss').expect(404);
    expect((await readPlanning(second)).proposals).toEqual([]);
    expect(await visibleTo(first)).toHaveLength(1);
  });

  it('Moteur indisponible : rien n’est proposé, et l’assistant peut toujours lire', async () => {
    const assisted = await demos.calculated();
    const [first, second] = await removals(assisted, 2);
    await propose(assisted, first ?? {});
    engine.failWith(HTTP_UNAVAILABLE);

    expect(await refusalOf(assisted, second ?? {})).toContain('Réessayez');
    expect((await readPlanning(assisted)).proposals).toMatchObject([{ state: 'PENDING' }]);
    expect(await visibleTo(assisted)).toMatchObject([{ status: 'PENDING', check: null }]);
  });

  it('Aucun nom ni identifiant interne dans la suite donnée aux propositions', async () => {
    const assisted = await demos.calculated();
    const answer = await propose(assisted, await oneRemoval(assisted));
    const text = JSON.stringify([answer, (await readPlanning(assisted)).proposals]);
    const people = await prisma.employee.findMany({
      where: { siteId: assisted.visitor.session.siteId },
    });

    expect(text).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/);
    for (const { firstName, lastName } of people) {
      expect(text).not.toContain(firstName);
      expect(text).not.toContain(lastName);
    }
  });
});

function removalOf({ employee, date, shiftTemplate, position }: Assignment) {
  return { removed: [{ employee, date, shiftTemplate, position }], added: [] };
}
