import type { INestApplication } from '@nestjs/common';
import {
  AdjustmentCheckUnavailableError,
  InapplicableAdjustmentError,
} from '@trame/api/scheduling/application';
import type {
  InMemoryAdjustmentChecker,
  InMemoryScheduleGenerations,
} from '@trame/api/scheduling/application/testing';
import type { Actor } from '@trame/platform/auth';
import { TEST_ACTOR_HEADER, testActorHeader } from '@trame/platform/auth/testing';
import {
  adjustmentChecksV1,
  MAX_ADJUSTMENTS_PER_CHECK,
  problemTypes,
  scheduleGenerationV1,
} from '@trame/shared/contracts';
import request from 'supertest';
import {
  SITE_A,
  admin,
  createScheduleGenerationTestApp,
  employee,
  manager,
  otherManager,
} from '../../testing/scheduling-test-app';

const collection = '/api/v1/schedule-generations';

describe('API de vérification des ajustements (US-070)', () => {
  let app: INestApplication;
  let generations: InMemoryScheduleGenerations;
  let adjustmentChecker: InMemoryAdjustmentChecker;
  let generationId: string;
  let assignment: { shiftId: string; employeeId: string };

  beforeEach(async () => {
    ({ app, generations, adjustmentChecker } = await createScheduleGenerationTestApp());
    const launched = await request(app.getHttpServer())
      .post(collection)
      .set(TEST_ACTOR_HEADER, testActorHeader(manager))
      .set('Idempotency-Key', 'request-1')
      .send({ siteId: SITE_A, weekStartsOn: '2026-11-23' });
    const generation = scheduleGenerationV1.parse(launched.body);
    generationId = generation.id;
    assignment = {
      shiftId: generation.problem.shifts[0]?.id ?? '',
      employeeId: generation.problem.employees[0]?.id ?? '',
    };
  });
  afterEach(async () => {
    await app.close();
  });

  function finish(): void {
    generations.finish(generationId, {
      status: 'OPTIMAL',
      schedule: { assignments: [assignment], shortfalls: [] },
    });
  }
  function check(
    actor: Actor,
    body: object = { adjustments: [{ removed: [assignment], added: [] }] },
    id = generationId,
  ) {
    return request(app.getHttpServer())
      .post(`${collection}/${id}/adjustment-checks`)
      .set(TEST_ACTOR_HEADER, testActorHeader(actor))
      .send(body);
  }
  function expectProblem(response: request.Response, status: number) {
    expect(response.status).toBe(status);
    expect(response.headers['content-type']).toMatch(/^application\/problem\+json/);
  }

  it.each([admin, manager])('rend le verdict du moteur, sans rien enregistrer', async (actor) => {
    finish();
    const before = await generations.findById(manager.organizationId, generationId);

    const response = await check(actor);

    expect(response.status).toBe(200);
    expect(adjustmentChecksV1.parse(response.body).checks).toHaveLength(1);
    expect(adjustmentChecker.requests[0]?.assignments).toEqual([assignment]);
    expect(await generations.findById(manager.organizationId, generationId)).toEqual(before);
    expect(generations.messages()).toHaveLength(1);
  });

  it('Employé : 403, le moteur n’est pas appelé', async () => {
    finish();

    expectProblem(await check(employee), 403);
    expect(adjustmentChecker.requests).toEqual([]);
  });

  it('Isolation : 404 pour une autre organisation ou un identifiant mal formé', async () => {
    finish();

    expectProblem(await check(otherManager), 404);
    expectProblem(await check(manager, undefined, 'pas-un-uuid'), 404);
    expect(adjustmentChecker.requests).toEqual([]);
  });

  it('422 tant que la génération n’a pas de planning', async () => {
    expectProblem(await check(manager), 422);
  });

  it('409 quand l’ajustement ne correspond plus au planning', async () => {
    finish();
    adjustmentChecker.failWith(new InapplicableAdjustmentError());

    expectProblem(await check(manager), 409);
  });

  it('Moteur indisponible : 503 typé, sans citer de règle', async () => {
    finish();
    adjustmentChecker.failWith(new AdjustmentCheckUnavailableError());

    const response = await check(manager);

    expectProblem(response, 503);
    expect(response.body.type).toBe(problemTypes.adjustmentCheckUnavailable);
    expect(response.body.detail).toBe(
      'La vérification est indisponible pour le moment. Rien n’a été modifié.',
    );
  });

  it('400 pour une demande vide, trop longue ou inattendue', async () => {
    finish();
    const one = { removed: [assignment], added: [] };

    expectProblem(await check(manager, { adjustments: [] }), 400);
    expectProblem(
      await check(manager, { adjustments: Array(MAX_ADJUSTMENTS_PER_CHECK + 1).fill(one) }),
      400,
    );
    expectProblem(await check(manager, { adjustments: [one], accepted: true }), 400);
  });
});
