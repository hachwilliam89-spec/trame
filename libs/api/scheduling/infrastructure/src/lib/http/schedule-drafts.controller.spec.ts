import type { INestApplication } from '@nestjs/common';
import { AdjustmentCheckUnavailableError } from '@trame/api/scheduling/application';
import type {
  InMemoryAdjustmentChecker,
  InMemoryScheduleGenerations,
  InMemoryWeekPlanningSource,
} from '@trame/api/scheduling/application/testing';
import type { Actor } from '@trame/platform/auth';
import { TEST_ACTOR_HEADER, testActorHeader } from '@trame/platform/auth/testing';
import {
  type AdjustmentCheckV1,
  problemTypes,
  scheduleDraftV1,
  scheduleGenerationV1,
} from '@trame/shared/contracts';
import request from 'supertest';
import {
  GENERATION_MONDAY,
  SITE_A,
  admin,
  createScheduleGenerationTestApp,
  employee,
  manager,
  organizationA,
  otherManager,
} from '../../testing/scheduling-test-app';

const collection = '/api/v1/schedule-generations';
const WRITES = ['adjustments', 'undo', 'redo', 'abandon'] as const;

describe('API du brouillon d’un planning (US-073)', () => {
  let app: INestApplication;
  let generations: InMemoryScheduleGenerations;
  let adjustmentChecker: InMemoryAdjustmentChecker;
  let planning: InMemoryWeekPlanningSource;
  let generationId: string;
  let assignment: { shiftId: string; employeeId: string };

  beforeEach(async () => {
    ({ app, generations, adjustmentChecker, planning } = await createScheduleGenerationTestApp());
    const generation = scheduleGenerationV1.parse((await launch('request-1')).body);
    generationId = generation.id;
    assignment = {
      shiftId: generation.problem.shifts[0]?.id ?? '',
      employeeId: generation.problem.employees[0]?.id ?? '',
    };
  });
  afterEach(async () => {
    await app.close();
  });

  function launch(key: string, body: object = {}) {
    return request(app.getHttpServer())
      .post(collection)
      .set(TEST_ACTOR_HEADER, testActorHeader(manager))
      .set('Idempotency-Key', key)
      .send({ siteId: SITE_A, weekStartsOn: '2026-11-23', ...body });
  }
  function finish(): void {
    generations.finish(generationId, {
      status: 'OPTIMAL',
      schedule: { assignments: [assignment], shortfalls: [] },
    });
  }
  function read(actor: Actor = manager, id = generationId) {
    return request(app.getHttpServer())
      .get(`${collection}/${id}/draft`)
      .set(TEST_ACTOR_HEADER, testActorHeader(actor));
  }
  function write(action: (typeof WRITES)[number], body: object, actor: Actor = manager) {
    return request(app.getHttpServer())
      .post(`${collection}/${generationId}/draft/${action}`)
      .set(TEST_ACTOR_HEADER, testActorHeader(actor))
      .send(body);
  }
  function removal(expectedVersion: number) {
    return { expectedVersion, adjustment: { removed: [assignment], added: [] } };
  }
  function bodyOf(action: (typeof WRITES)[number]): object {
    return action === 'adjustments' ? removal(0) : { expectedVersion: 0 };
  }
  function expectProblem(response: request.Response, status: number, type = 'about:blank') {
    expect(response.status).toBe(status);
    expect(response.headers['content-type']).toMatch(/^application\/problem\+json/);
    expect(response.body.type).toBe(type);
  }

  it.each([admin, manager])('ajuste, annule, rétablit puis revient au calcul', async (actor) => {
    finish();
    const opened = scheduleDraftV1.parse((await read(actor)).body);
    expect(opened).toMatchObject({ generationId, version: 0, updatedAt: null, canUndo: false });

    const adjusted = await write('adjustments', removal(0), actor);
    expect(adjusted.status).toBe(200);
    expect(scheduleDraftV1.parse(adjusted.body)).toEqual({
      generationId,
      version: 1,
      schedule: {
        assignments: [],
        shortfalls: [{ shiftId: assignment.shiftId, requiredCount: 2, assignedCount: 0 }],
      },
      adjustments: [{ removed: [assignment], added: [] }],
      violations: [],
      canUndo: true,
      canRedo: false,
      updatedAt: '2026-11-17T10:00:00Z',
    });
    expect((await read(actor)).body).toEqual(adjusted.body);

    const undone = await write('undo', { expectedVersion: 1 }, actor);
    expect(undone.body).toMatchObject({ version: 2, canUndo: false, canRedo: true });
    const redone = await write('redo', { expectedVersion: 2 }, actor);
    expect(redone.body).toMatchObject({ version: 3, schedule: adjusted.body.schedule });
    const abandoned = await write('abandon', { expectedVersion: 3 }, actor);
    expect(abandoned.body).toMatchObject({ version: 4, canUndo: false, canRedo: false });
  });

  it('BDD Employé : 403, sans lire ni écrire', async () => {
    finish();

    expectProblem(await read(employee), 403);
    for (const action of WRITES) {
      expectProblem(await write(action, bodyOf(action), employee), 403);
    }
    expect((await read()).body.version).toBe(0);
  });

  it('BDD Démonstrations séparées : 404 pour une autre organisation', async () => {
    finish();

    expectProblem(await read(otherManager), 404);
    expectProblem(await read(manager, 'pas-un-uuid'), 404);
    for (const action of WRITES) {
      expectProblem(await write(action, bodyOf(action), otherManager), 404);
    }
    expect((await read()).body.version).toBe(0);
  });

  it('BDD Planning modifié ailleurs : 409 avec la version à jour', async () => {
    finish();
    await write('adjustments', removal(0));

    for (const action of WRITES) {
      const conflict = await write(action, bodyOf(action));
      expectProblem(conflict, 409, problemTypes.scheduleDraftChanged);
      expect(conflict.body.currentVersion).toBe(1);
    }
  });

  it('BDD Ajustement refusé : 422 avec les faits du moteur', async () => {
    finish();
    const refused: AdjustmentCheckV1 = {
      verdict: 'INFEASIBLE',
      accepted: false,
      violations: [
        {
          ruleId: 'REPOS_QUOTIDIEN_MIN',
          employeeId: assignment.employeeId,
          shiftIds: [assignment.shiftId],
          blocking: true,
          measure: { measuredMinutes: 550, limitMinutes: 660 },
          missingSkills: [],
        },
      ],
      coverage: [],
    };
    adjustmentChecker.answerWith(refused);

    const response = await write('adjustments', removal(0));

    expectProblem(response, 422, problemTypes.adjustmentRefused);
    expect(response.body.check).toEqual(refused);
  });

  it('BDD Moteur indisponible : 503, et rien n’est enregistré', async () => {
    finish();
    adjustmentChecker.failWith(new AdjustmentCheckUnavailableError());

    expectProblem(
      await write('adjustments', removal(0)),
      503,
      problemTypes.adjustmentCheckUnavailable,
    );
    expect((await read()).body.version).toBe(0);
  });

  it('BDD Scénario modifié depuis le calcul : 409 typé', async () => {
    finish();
    const week = await planning.read(organizationA, SITE_A, GENERATION_MONDAY);
    if (week === undefined) {
      throw new Error('La semaine de test doit exister.');
    }
    planning.define(organizationA, { ...week, employees: [] });

    expectProblem(await write('adjustments', removal(0)), 409, problemTypes.scenarioChanged);
  });

  it('BDD Relancer le calcul : 409 sans confirmation, puis lancé avec elle', async () => {
    finish();
    await write('adjustments', removal(0));

    expectProblem(await launch('request-2'), 409, problemTypes.adjustmentsWouldBeLost);
    expect((await launch('request-2', { abandonAdjustments: true })).status).toBe(202);
    expectProblem(
      await write('undo', { expectedVersion: 0 }),
      409,
      problemTypes.scheduleDraftChanged,
    );
    expectProblem(await write('adjustments', removal(1)), 409, problemTypes.scheduleSuperseded);
  });

  it('409 quand il n’y a rien à annuler ni à rétablir', async () => {
    finish();

    expectProblem(await write('undo', { expectedVersion: 0 }), 409);
    expectProblem(await write('redo', { expectedVersion: 0 }), 409);
  });

  it('422 tant que la génération n’a pas de planning', async () => {
    expectProblem(await read(), 422);
    expectProblem(await write('adjustments', removal(0)), 422);
  });

  it('400 sans version, ou avec un champ inattendu', async () => {
    finish();

    expectProblem(await write('undo', {}), 400);
    expectProblem(await write('adjustments', { expectedVersion: 0 }), 400);
    expectProblem(await write('adjustments', { ...removal(0), force: true }), 400);
  });
});
