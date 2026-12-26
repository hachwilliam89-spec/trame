import type { INestApplication } from '@nestjs/common';
import { ProposeAdjustment } from '@trame/api/scheduling/application';
import type { InMemoryScheduleGenerations } from '@trame/api/scheduling/application/testing';
import type { Actor } from '@trame/platform/auth';
import { TEST_ACTOR_HEADER, testActorHeader } from '@trame/platform/auth/testing';
import {
  adjustmentProposalsV1,
  problemTypes,
  scheduleDraftV1,
  scheduleGenerationV1,
} from '@trame/shared/contracts';
import request from 'supertest';
import {
  GENERATION_MONDAY,
  SITE_A,
  createScheduleGenerationTestApp,
  employee,
  manager,
  organizationA,
  otherManager,
} from '../../testing/scheduling-test-app';

const GENERATIONS = '/api/v1/schedule-generations';
const PROPOSALS = '/api/v1/adjustment-proposals';

describe('API des propositions d’un assistant (#168)', () => {
  let app: INestApplication;
  let generations: InMemoryScheduleGenerations;
  let generationId: string;
  let proposalId: string;

  beforeEach(async () => {
    ({ app, generations } = await createScheduleGenerationTestApp());
    const launched = await request(app.getHttpServer())
      .post(GENERATIONS)
      .set(TEST_ACTOR_HEADER, testActorHeader(manager))
      .set('Idempotency-Key', 'request-1')
      .send({ siteId: SITE_A, weekStartsOn: '2026-11-23' });
    const generation = scheduleGenerationV1.parse(launched.body);
    generationId = generation.id;
    const assignment = {
      shiftId: generation.problem.shifts[0]?.id ?? '',
      employeeId: generation.problem.employees[0]?.id ?? '',
    };
    generations.finish(generationId, {
      status: 'OPTIMAL',
      schedule: { assignments: [assignment], shortfalls: [] },
    });
    const { proposal } = await app.get(ProposeAdjustment).execute({
      organizationId: organizationA,
      siteId: SITE_A,
      weekStartsOn: GENERATION_MONDAY,
      generationId,
      adjustment: { removed: [assignment], added: [] },
    });
    proposalId = proposal?.id ?? '';
  });
  afterEach(async () => {
    await app.close();
  });

  function list(actor: Actor = manager) {
    return request(app.getHttpServer())
      .get(`${GENERATIONS}/${generationId}/proposals`)
      .set(TEST_ACTOR_HEADER, testActorHeader(actor));
  }
  function decide(decision: 'apply' | 'dismiss', actor: Actor = manager, id = proposalId) {
    return request(app.getHttpServer())
      .post(`${PROPOSALS}/${id}/${decision}`)
      .set(TEST_ACTOR_HEADER, testActorHeader(actor))
      .send(decision === 'apply' ? { expectedVersion: 0 } : {});
  }
  const listed = async () => adjustmentProposalsV1.parse((await list().expect(200)).body).proposals;

  it('montre la proposition, puis l’applique et rend le brouillon à jour', async () => {
    expect(await listed()).toMatchObject([
      { id: proposalId, generationId, status: 'PENDING', check: { accepted: true } },
    ]);

    const response = await decide('apply').expect(200);

    expect(scheduleDraftV1.parse(response.body)).toMatchObject({
      version: 1,
      canUndo: true,
      schedule: { assignments: [] },
    });
    expect(await listed()).toEqual([]);
  });

  it('refuse la proposition, et le répéter ne change rien', async () => {
    await decide('dismiss').expect(204);
    await decide('dismiss').expect(204);

    expect(await listed()).toEqual([]);
  });

  it('dit qu’une proposition déjà décidée ne s’applique plus', async () => {
    await decide('dismiss').expect(204);

    const response = await decide('apply').expect(409);

    expect(response.body.type).toBe(problemTypes.proposalOutdated);
  });

  it('ne montre rien à une autre organisation, qui ne peut ni appliquer ni refuser', async () => {
    await list(otherManager).expect(404);
    await decide('apply', otherManager).expect(404);
    await decide('dismiss', otherManager).expect(404);
    await decide('dismiss', manager, 'mal-forme').expect(404);

    expect(await listed()).toHaveLength(1);
  });

  it('est réservée aux managers et aux administrateurs', async () => {
    await list(employee).expect(403);
    await decide('apply', employee).expect(403);
    await decide('dismiss', employee).expect(403);
  });
});
