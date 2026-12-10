import type { INestApplication } from '@nestjs/common';
import { shiftDurationsV1, shiftTemplatePageV1, shiftTemplateV1 } from '@trame/shared/contracts';
import { TestClient, createOrganizationTestApp, testActors } from '../../testing';

const night = {
  label: 'Nuit',
  startTime: '22:00',
  endTime: '06:00',
  break: { startTime: '02:00', durationMinutes: 30 },
};
const UNKNOWN_ID = '0190f0a0-0000-7000-8000-0000000000ff';

describe('API des créneaux types', () => {
  let app: INestApplication;
  let admin: TestClient;
  let manager: TestClient;
  let adminOfB: TestClient;
  let siteId: string;

  beforeEach(async () => {
    app = await createOrganizationTestApp();
    admin = new TestClient(app, testActors.adminOfA);
    manager = new TestClient(app, testActors.managerOfA);
    adminOfB = new TestClient(app, testActors.adminOfB);

    const site = await admin.post('/sites', {
      code: 'COL',
      name: 'Colmar',
      timeZone: 'Europe/Paris',
    });
    siteId = site.body.id;
  });

  afterEach(async () => {
    await app.close();
  });

  describe('POST /sites/:siteId/shift-templates', () => {
    it('crée un créneau de nuit conforme au contrat', async () => {
      const response = await admin.post(`/sites/${siteId}/shift-templates`, night);

      expect(response.status).toBe(201);
      expect(shiftTemplateV1.parse(response.body)).toMatchObject({
        siteId,
        ...night,
        crossesMidnight: true,
        revision: 1,
        updatedAt: response.body.createdAt,
      });
    });

    it('refuse un créneau sans pause, avec un pointeur vers la pause (US-030)', async () => {
      const response = await admin.post(`/sites/${siteId}/shift-templates`, {
        ...night,
        break: null,
      });

      expect(response.status).toBe(400);
      expect(response.body.errors).toEqual([expect.objectContaining({ pointer: '#/break' })]);
    });

    it('refuse une pause hors du créneau, avec un pointeur vers la pause', async () => {
      const response = await admin.post(`/sites/${siteId}/shift-templates`, {
        ...night,
        break: { startTime: '07:00', durationMinutes: 30 },
      });

      expect(response.status).toBe(400);
      expect(response.body.errors).toEqual([
        expect.objectContaining({ pointer: '#/break', code: 'break_outside_shift' }),
      ]);
    });

    it("refuse un créneau qui finit à l'heure où il commence", async () => {
      const response = await admin.post(`/sites/${siteId}/shift-templates`, {
        ...night,
        endTime: '22:00',
        break: { startTime: '22:00', durationMinutes: 15 },
      });

      expect(response.status).toBe(400);
      expect(response.body.errors).toEqual([expect.objectContaining({ pointer: '#/endTime' })]);
    });

    it('refuse un libellé contenant le caractère NUL, avec un pointeur vers le champ', async () => {
      const response = await admin.post(`/sites/${siteId}/shift-templates`, {
        ...night,
        label: 'Nu\u0000it',
      });

      expect(response.status).toBe(400);
      expect(response.body.errors).toEqual([expect.objectContaining({ pointer: '#/label' })]);
    });

    it('refuse une heure mal formée', async () => {
      const response = await admin.post(`/sites/${siteId}/shift-templates`, {
        ...night,
        startTime: '24:00',
      });

      expect(response.status).toBe(400);
      expect(response.body.errors).toEqual([expect.objectContaining({ pointer: '#/startTime' })]);
    });

    it('accepte deux créneaux du même libellé : chacun a son identifiant', async () => {
      const first = await admin.post(`/sites/${siteId}/shift-templates`, night);
      const second = await admin.post(`/sites/${siteId}/shift-templates`, night);

      expect(second.status).toBe(201);
      expect(second.body.id).not.toBe(first.body.id);
    });

    it("accès croisé : répond 404 sur le site d'une autre organisation", async () => {
      const response = await adminOfB.post(`/sites/${siteId}/shift-templates`, night);

      expect(response.status).toBe(404);
    });

    it('refuse un manager (403)', async () => {
      expect((await manager.post(`/sites/${siteId}/shift-templates`, night)).status).toBe(403);
    });
  });

  describe('GET /sites/:siteId/shift-templates', () => {
    it('liste les créneaux du site', async () => {
      await admin.post(`/sites/${siteId}/shift-templates`, night);

      const response = await manager.get(`/sites/${siteId}/shift-templates`);

      expect(shiftTemplatePageV1.parse(response.body).items.map((item) => item.label)).toEqual([
        'Nuit',
      ]);
      expect(response.body.items[0].revision).toBe(1);
    });

    it("accès croisé : répond 404 sur le site d'une autre organisation, plutôt qu'une liste vide", async () => {
      await admin.post(`/sites/${siteId}/shift-templates`, night);

      expect((await adminOfB.get(`/sites/${siteId}/shift-templates`)).status).toBe(404);
    });
  });

  describe('PUT /sites/:siteId/shift-templates/:shiftTemplateId (US-094)', () => {
    const morning = {
      label: 'Matin',
      startTime: '06:00',
      endTime: '13:20',
      break: { startTime: '10:00', durationMinutes: 20 },
    };
    const longerMorning = { ...morning, endTime: '14:20', expectedRevision: 1 };
    let morningPath: string;

    beforeEach(async () => {
      const created = await admin.post(`/sites/${siteId}/shift-templates`, morning);
      morningPath = `/sites/${siteId}/shift-templates/${created.body.id}`;
    });

    async function morningAsListed() {
      const listed = await manager.get(`/sites/${siteId}/shift-templates`);
      return shiftTemplatePageV1.parse(listed.body).items[0];
    }

    it('BDD : le manager allonge le créneau du matin, la liste rend la nouvelle révision', async () => {
      const response = await manager.put(morningPath, longerMorning);

      expect(response.status).toBe(200);
      expect(shiftTemplateV1.parse(response.body)).toMatchObject({
        endTime: '14:20',
        revision: 2,
        updatedAt: '2026-11-02T08:00:00Z',
      });
      expect(await morningAsListed()).toEqual(response.body);
    });

    it('un PUT identique au créneau actuel fait quand même avancer la révision', async () => {
      const response = await admin.put(morningPath, { ...morning, expectedRevision: 1 });

      expect(response.body.revision).toBe(2);
    });

    it('BDD : refuse une révision dépassée (409), sans écraser la plus récente', async () => {
      await manager.put(morningPath, longerMorning);

      const stale = await admin.put(morningPath, { ...morning, expectedRevision: 1 });

      expect(stale.status).toBe(409);
      expect(stale.headers['content-type']).toContain('application/problem+json');
      expect(stale.body.detail).toBe('Ce créneau a changé depuis sa lecture : rechargez-le.');
      expect((await morningAsListed())?.endTime).toBe('14:20');
    });

    it.each([
      ['une pause hors du créneau', { break: { startTime: '15:00', durationMinutes: 20 } }],
      [
        'un début égal à la fin',
        { endTime: '06:00', break: { startTime: '06:00', durationMinutes: 20 } },
      ],
    ])('BDD : refuse %s (400), sans rien modifier', async (_case, change) => {
      const response = await manager.put(morningPath, { ...longerMorning, ...change });

      expect(response.status).toBe(400);
      expect((await morningAsListed())?.revision).toBe(1);
    });

    it.each([
      ['absente', undefined],
      ['une chaîne', '1'],
      ['zéro', 0],
      ['négative', -1],
    ])('refuse une révision %s (400)', async (_case, expectedRevision) => {
      const response = await manager.put(morningPath, { ...longerMorning, expectedRevision });

      expect(response.status).toBe(400);
    });

    it('BDD isolation : une autre organisation, ou le créneau sous un autre site, reçoit 404', async () => {
      const otherSite = await admin.post('/sites', {
        code: 'MUL',
        name: 'Mulhouse',
        timeZone: 'Europe/Paris',
      });
      const shiftTemplateId = morningPath.split('/').at(-1) ?? '';

      const foreign = await adminOfB.put(morningPath, longerMorning);
      const underOtherSite = await admin.put(
        `/sites/${otherSite.body.id}/shift-templates/${shiftTemplateId}`,
        longerMorning,
      );
      const unknown = await admin.put(
        `/sites/${siteId}/shift-templates/${UNKNOWN_ID}`,
        longerMorning,
      );

      expect([foreign.status, underOtherSite.status, unknown.status]).toEqual([404, 404, 404]);
      expect((await morningAsListed())?.revision).toBe(1);
    });

    it('refuse un employé (403) et un anonyme (401)', async () => {
      const employee = new TestClient(app, testActors.employeeOfA);
      const anonymous = new TestClient(app);

      expect((await employee.put(morningPath, longerMorning)).status).toBe(403);
      expect((await anonymous.put(morningPath, longerMorning)).status).toBe(401);
    });
  });

  describe('GET /sites/:siteId/shift-templates/:shiftTemplateId/durations', () => {
    let shiftTemplateId: string;

    beforeEach(async () => {
      const created = await admin.post(`/sites/${siteId}/shift-templates`, night);
      shiftTemplateId = created.body.id;
    });

    // Scénario : Créneau de nuit au changement d'heure (US-030).
    it("la nuit du passage à l'heure d'hiver, l'amplitude vaut 9 h et le temps effectif 8 h 30", async () => {
      const response = await manager.get(
        `/sites/${siteId}/shift-templates/${shiftTemplateId}/durations?date=2026-10-24`,
      );

      expect(response.status).toBe(200);
      expect(shiftDurationsV1.parse(response.body)).toEqual({
        date: '2026-10-24',
        startsAt: '2026-10-24T20:00:00Z',
        endsAt: '2026-10-25T05:00:00Z',
        amplitudeMinutes: 540,
        breakMinutes: 30,
        effectiveMinutes: 510,
      });
    });

    it('refuse une date absente ou mal formée', async () => {
      const path = `/sites/${siteId}/shift-templates/${shiftTemplateId}/durations`;

      expect((await manager.get(path)).status).toBe(400);
      expect((await manager.get(`${path}?date=2026-02-30`)).status).toBe(400);
    });

    it('répond 404 pour un créneau absent', async () => {
      const response = await manager.get(
        `/sites/${siteId}/shift-templates/${UNKNOWN_ID}/durations?date=2026-10-24`,
      );

      expect(response.status).toBe(404);
    });

    it("accès croisé : répond 404 pour le créneau d'une autre organisation", async () => {
      const response = await adminOfB.get(
        `/sites/${siteId}/shift-templates/${shiftTemplateId}/durations?date=2026-10-24`,
      );

      expect(response.status).toBe(404);
    });

    it("répond 404 quand le créneau appartient à un autre site de l'organisation", async () => {
      const otherSite = await admin.post('/sites', {
        code: 'LYS',
        name: 'Lyon',
        timeZone: 'Europe/Paris',
      });

      const response = await manager.get(
        `/sites/${otherSite.body.id}/shift-templates/${shiftTemplateId}/durations?date=2026-10-24`,
      );

      expect(response.status).toBe(404);
    });
  });
});
