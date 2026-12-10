import type { INestApplication } from '@nestjs/common';
import { siteRuleParametersV1 } from '@trame/shared/contracts';
import {
  ORGANIZATION_A,
  type RulesTestApp,
  createRulesTestApp,
  getAs,
  putAs,
  testActors,
} from '../../testing/rules-test-app';

const WAREHOUSE = '0190f0a0-0000-7000-8000-0000000000d1';
const PATH = `/sites/${WAREHOUSE}/rule-parameters`;
const legalValues = {
  REPOS_QUOTIDIEN_MIN: 660,
  DUREE_QUOTIDIENNE_MAX: 600,
  DUREE_HEBDOMADAIRE_MAX: 2880,
};

describe('API des paramètres de règles (US-094)', () => {
  let testApp: RulesTestApp;
  let app: INestApplication;

  beforeEach(async () => {
    testApp = await createRulesTestApp();
    app = testApp.app;
    testApp.catalog.addSite(ORGANIZATION_A, WAREHOUSE);
  });
  afterEach(async () => {
    await app.close();
  });

  it('BDD : un site sans paramètre rend 11 h, 10 h et 48 h, avec bornes, références et règles verrouillées', async () => {
    const response = await getAs(app, testActors.managerOfA, PATH);

    expect(response.status).toBe(200);
    const parameters = siteRuleParametersV1.parse(response.body);
    expect(parameters.rules.map((rule) => [rule.id, rule.minutes])).toEqual([
      ['REPOS_QUOTIDIEN_MIN', 660],
      ['DUREE_QUOTIDIENNE_MAX', 600],
      ['DUREE_HEBDOMADAIRE_MAX', 2880],
    ]);
    expect(parameters.rules[2]).toMatchObject({
      minimumMinutes: 1680,
      maximumMinutes: 2880,
      legalLimitMinutes: 2880,
      legalLimitKind: 'MAXIMUM',
      legalReference: 'C. trav. art. L3121-20',
    });
    expect(parameters.lockedRules).toEqual([
      'HABILITATION_REQUISE',
      'UN_SEUL_SHIFT',
      'VOLUME_CONTRACTUEL',
      'INDISPONIBILITE',
    ]);
    expect(parameters).toMatchObject({ siteId: WAREHOUSE, revision: 0, updatedAt: null });
  });

  it('BDD : le manager fixe la durée hebdomadaire à 30 h, la lecture rend la nouvelle révision', async () => {
    const response = await putAs(app, testActors.managerOfA, PATH, {
      expectedRevision: 0,
      values: { ...legalValues, DUREE_HEBDOMADAIRE_MAX: 1800 },
    });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ revision: 1, updatedAt: '2026-12-10T10:00:00Z' });
    expect(response.body.rules[2].minutes).toBe(1800);
    expect((await getAs(app, testActors.adminOfA, PATH)).body).toEqual(response.body);
  });

  it('BDD : refuse un repos quotidien de 9 h (400), avec le minimum légal et sa référence', async () => {
    const response = await putAs(app, testActors.managerOfA, PATH, {
      expectedRevision: 0,
      values: { ...legalValues, REPOS_QUOTIDIEN_MIN: 540 },
    });

    expect(response.status).toBe(400);
    expect(JSON.stringify(response.body)).toContain('Minimum légal : 11 h (C. trav. art. L3131-1)');
    expect((await getAs(app, testActors.managerOfA, PATH)).body.revision).toBe(0);
  });

  it('BDD : refuse une durée hebdomadaire de 27 h (400)', async () => {
    const response = await putAs(app, testActors.managerOfA, PATH, {
      expectedRevision: 0,
      values: { ...legalValues, DUREE_HEBDOMADAIRE_MAX: 27 * 60 },
    });

    expect(response.status).toBe(400);
  });

  it('BDD : refuse une valeur pour une règle verrouillée (400)', async () => {
    const response = await putAs(app, testActors.managerOfA, PATH, {
      expectedRevision: 0,
      values: { ...legalValues, UN_SEUL_SHIFT: 1 },
    });

    expect(response.status).toBe(400);
  });

  it('BDD : refuse une révision dépassée (409), sans écraser la plus récente', async () => {
    await putAs(app, testActors.managerOfA, PATH, {
      expectedRevision: 0,
      values: { ...legalValues, DUREE_HEBDOMADAIRE_MAX: 1800 },
    });

    const stale = await putAs(app, testActors.adminOfA, PATH, {
      expectedRevision: 0,
      values: legalValues,
    });

    expect(stale.status).toBe(409);
    expect(stale.headers['content-type']).toContain('application/problem+json');
    expect(stale.body.detail).toBe(
      'Les règles de ce site ont changé depuis leur lecture : rechargez-les.',
    );
    expect((await getAs(app, testActors.managerOfA, PATH)).body.rules[2].minutes).toBe(1800);
  });

  it('BDD isolation : une autre organisation reçoit 404, en lecture comme en écriture', async () => {
    const read = await getAs(app, testActors.managerOfB, PATH);
    const write = await putAs(app, testActors.managerOfB, PATH, {
      expectedRevision: 0,
      values: legalValues,
    });

    expect([read.status, write.status]).toEqual([404, 404]);
    expect((await getAs(app, testActors.managerOfA, PATH)).body.revision).toBe(0);
  });

  it('refuse un employé (403), un anonyme (401) et un corps sans révision (400)', async () => {
    const body = { expectedRevision: 0, values: legalValues };

    expect((await getAs(app, testActors.employeeOfA, PATH)).status).toBe(403);
    expect((await putAs(app, testActors.employeeOfA, PATH, body)).status).toBe(403);
    expect((await putAs(app, undefined, PATH, body)).status).toBe(401);
    expect((await putAs(app, testActors.managerOfA, PATH, { values: legalValues })).status).toBe(
      400,
    );
  });
});
