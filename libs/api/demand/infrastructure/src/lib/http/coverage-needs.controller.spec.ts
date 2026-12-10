import type { INestApplication } from '@nestjs/common';
import {
  type DemandTestApp,
  ORGANIZATION_A,
  createDemandTestApp,
  getAs,
  putAs,
  testActors,
} from '../../testing/demand-test-app';

const WAREHOUSE = '0190f0a0-0000-7000-8000-0000000000d1';
const SECOND_SITE = '0190f0a0-0000-7000-8000-0000000000d2';
const MORNING_OF_SECOND_SITE = '0190f0a0-0000-7000-8000-0000000000a9';
const MORNING = '0190f0a0-0000-7000-8000-0000000000a1';
const FORKLIFT_DRIVER = '0190f0a0-0000-7000-8000-0000000000b1';
const UNKNOWN_ID = '0190f0a0-0000-7000-8000-0000000000ff';
const WEEK_PATH = `/coverage-needs?siteId=${WAREHOUSE}&weekStartsOn=2026-11-16`;

describe('API des besoins de couverture (US-050, jalon 1)', () => {
  let testApp: DemandTestApp;
  let app: INestApplication;

  beforeEach(async () => {
    testApp = await createDemandTestApp();
    app = testApp.app;
    testApp.catalog.addSite(ORGANIZATION_A, WAREHOUSE);
    testApp.catalog.addShiftTemplate(ORGANIZATION_A, WAREHOUSE, MORNING);
    testApp.catalog.addPosition(ORGANIZATION_A, WAREHOUSE, FORKLIFT_DRIVER);
  });
  afterEach(async () => {
    await app.close();
  });

  async function defineWeek(): Promise<void> {
    await testApp.defineWeeklyCoverage.execute({
      organizationId: ORGANIZATION_A,
      siteId: WAREHOUSE,
      weekStartsOn: Temporal.PlainDate.from('2026-11-16'),
      needs: [
        {
          date: Temporal.PlainDate.from('2026-11-21'),
          shiftTemplateId: MORNING,
          positionId: FORKLIFT_DRIVER,
          requiredCount: 3,
        },
        {
          date: Temporal.PlainDate.from('2026-11-16'),
          shiftTemplateId: MORNING,
          positionId: FORKLIFT_DRIVER,
          requiredCount: 2,
        },
      ],
      expectedRevision: 0,
    });
  }

  it('renvoie les besoins d’une semaine, triés par jour', async () => {
    await defineWeek();

    const response = await getAs(app, testActors.managerOfA, WEEK_PATH);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      siteId: WAREHOUSE,
      weekStartsOn: '2026-11-16',
      needs: [
        {
          date: '2026-11-16',
          shiftTemplateId: MORNING,
          positionId: FORKLIFT_DRIVER,
          requiredCount: 2,
        },
        {
          date: '2026-11-21',
          shiftTemplateId: MORNING,
          positionId: FORKLIFT_DRIVER,
          requiredCount: 3,
        },
      ],
      revision: 1,
      updatedAt: '2026-11-15T08:00:00Z',
    });
  });

  it('renvoie une grille vide pour une semaine jamais définie', async () => {
    const response = await getAs(app, testActors.adminOfA, WEEK_PATH);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      siteId: WAREHOUSE,
      weekStartsOn: '2026-11-16',
      needs: [],
      revision: 0,
      updatedAt: null,
    });
  });

  it('BDD isolation : le site d’une autre organisation est indiscernable d’un site absent', async () => {
    await defineWeek();
    const missingPath = `/coverage-needs?siteId=${UNKNOWN_ID}&weekStartsOn=2026-11-16`;

    const foreign = await getAs(app, testActors.managerOfB, WEEK_PATH);
    const missing = await getAs(app, testActors.managerOfB, missingPath);

    expect(foreign.status).toBe(404);
    expect(foreign.body).toEqual(missing.body);
  });

  it.each([
    ['sans site', '/coverage-needs?weekStartsOn=2026-11-16'],
    ['sans semaine', `/coverage-needs?siteId=${WAREHOUSE}`],
    ['avec un jour mal formé', `/coverage-needs?siteId=${WAREHOUSE}&weekStartsOn=16-11-2026`],
    ['avec un mardi', `/coverage-needs?siteId=${WAREHOUSE}&weekStartsOn=2026-11-17`],
  ])('refuse une demande %s', async (_case, path) => {
    const response = await getAs(app, testActors.managerOfA, path);

    expect(response.status).toBe(400);
  });

  it('refuse un employé, qui ne consulte pas les besoins du site, et un anonyme', async () => {
    expect((await getAs(app, testActors.employeeOfA, WEEK_PATH)).status).toBe(403);
    expect((await getAs(app, undefined, WEEK_PATH)).status).toBe(401);
  });

  describe('définition par PUT (US-094)', () => {
    function saturdayMorning(requiredCount: number) {
      return {
        date: '2026-11-21',
        shiftTemplateId: MORNING,
        positionId: FORKLIFT_DRIVER,
        requiredCount,
      };
    }

    it('BDD : ramène un besoin de 3 à 2 caristes, sur la révision lue', async () => {
      await defineWeek();

      const response = await putAs(app, testActors.managerOfA, WEEK_PATH, {
        expectedRevision: 1,
        needs: [saturdayMorning(2)],
      });

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({ needs: [saturdayMorning(2)], revision: 2 });
      expect((await getAs(app, testActors.managerOfA, WEEK_PATH)).body).toEqual(response.body);
    });

    it('BDD : un besoin à 0 disparaît de la lecture', async () => {
      await defineWeek();

      const response = await putAs(app, testActors.adminOfA, WEEK_PATH, {
        expectedRevision: 1,
        needs: [saturdayMorning(0)],
      });

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({ needs: [], revision: 2 });
    });

    it('BDD : refuse une écriture sur une révision ancienne (409), sans écraser la plus récente', async () => {
      await defineWeek();
      const recent = await putAs(app, testActors.managerOfA, WEEK_PATH, {
        expectedRevision: 1,
        needs: [saturdayMorning(2)],
      });

      const stale = await putAs(app, testActors.adminOfA, WEEK_PATH, {
        expectedRevision: 1,
        needs: [],
      });

      expect(stale.status).toBe(409);
      expect(stale.headers['content-type']).toContain('application/problem+json');
      expect(stale.body.detail).toBe(
        'Les besoins de cette semaine ont changé depuis leur lecture : rechargez-les.',
      );
      expect((await getAs(app, testActors.managerOfA, WEEK_PATH)).body).toEqual(recent.body);
    });

    it('BDD : refuse deux lignes pour la même case (400), sans modifier la semaine', async () => {
      await defineWeek();
      const before = await getAs(app, testActors.managerOfA, WEEK_PATH);

      const response = await putAs(app, testActors.managerOfA, WEEK_PATH, {
        expectedRevision: 1,
        needs: [saturdayMorning(2), saturdayMorning(0)],
      });

      expect(response.status).toBe(400);
      expect((await getAs(app, testActors.managerOfA, WEEK_PATH)).body).toEqual(before.body);
    });

    it('BDD : refuse un créneau d’un autre site (404) et un besoin hors de la semaine (400)', async () => {
      testApp.catalog.addSite(ORGANIZATION_A, SECOND_SITE);
      testApp.catalog.addShiftTemplate(ORGANIZATION_A, SECOND_SITE, MORNING_OF_SECOND_SITE);

      const otherSite = await putAs(app, testActors.managerOfA, WEEK_PATH, {
        expectedRevision: 0,
        needs: [{ ...saturdayMorning(2), shiftTemplateId: MORNING_OF_SECOND_SITE }],
      });
      const outsideWeek = await putAs(app, testActors.managerOfA, WEEK_PATH, {
        expectedRevision: 0,
        needs: [{ ...saturdayMorning(2), date: '2026-11-23' }],
      });

      expect(otherSite.status).toBe(404);
      expect(outsideWeek.status).toBe(400);
      expect((await getAs(app, testActors.managerOfA, WEEK_PATH)).body.revision).toBe(0);
    });

    it('BDD isolation : une autre organisation reçoit 404, sans rien modifier', async () => {
      await defineWeek();
      const before = await getAs(app, testActors.managerOfA, WEEK_PATH);

      const response = await putAs(app, testActors.managerOfB, WEEK_PATH, {
        expectedRevision: 1,
        needs: [],
      });

      expect(response.status).toBe(404);
      expect((await getAs(app, testActors.managerOfA, WEEK_PATH)).body).toEqual(before.body);
    });

    it('refuse un employé, un anonyme et un corps sans révision', async () => {
      const body = { expectedRevision: 0, needs: [] };

      expect((await putAs(app, testActors.employeeOfA, WEEK_PATH, body)).status).toBe(403);
      expect((await putAs(app, undefined, WEEK_PATH, body)).status).toBe(401);
      expect((await putAs(app, testActors.managerOfA, WEEK_PATH, { needs: [] })).status).toBe(400);
    });
  });
});
