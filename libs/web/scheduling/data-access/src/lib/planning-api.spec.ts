import { problemTypes } from '@trame/shared/contracts/problem-types';
import { PlanningHttpError } from './api-client';
import { PlanningApi } from './planning-api';

const SITE = '0190f0a0-0000-7000-8000-0000000000d1';
const CURSOR = '0190f0a0-0000-7000-8000-0000000000e1';
const CREATED_AT = '2026-11-17T08:00:00.000Z';

function employee(id: string) {
  return {
    id,
    siteId: SITE,
    firstName: 'Camille',
    lastName: 'Laurent',
    qualifications: [],
    createdAt: CREATED_AT,
  };
}

/** `fetch` simulé : répond selon le chemin et garde chaque requête. */
function fakeFetch(answer: (url: URL, options: RequestInit) => Response) {
  const requests: { url: URL; options: RequestInit }[] = [];
  const request: typeof fetch = (input, options) => {
    const url = new URL(String(input), 'http://localhost');
    requests.push({ url, options: options ?? {} });
    return Promise.resolve(answer(url, options ?? {}));
  };
  return { requests, request };
}

describe('Client HTTP du planning', () => {
  const signal = new AbortController().signal;

  it('lit les générations de la semaine avec le jeton, sans cookie ni redirection', async () => {
    const { requests, request } = fakeFetch(() =>
      Response.json({ latestAttempt: null, latestSchedule: null }),
    );
    const api = new PlanningApi(async () => 'opaque-access-token', '/api/v1', request);

    await expect(api.week(SITE, '2026-11-23', signal)).resolves.toEqual({
      latestAttempt: null,
      latestSchedule: null,
    });

    const sent = requests[0];
    expect(sent?.url.pathname).toBe('/api/v1/schedule-generations');
    expect(sent?.url.searchParams.get('siteId')).toBe(SITE);
    expect(sent?.url.searchParams.get('weekStartsOn')).toBe('2026-11-23');
    expect(new Headers(sent?.options.headers).get('authorization')).toBe(
      'Bearer opaque-access-token',
    );
    expect(sent?.options.credentials).toBe('omit');
    expect(sent?.options.redirect).toBe('error');
  });

  it('identifie un visiteur par le cookie du site, sans en-tête Authorization (US-021)', async () => {
    const { requests, request } = fakeFetch(() =>
      Response.json({ latestAttempt: null, latestSchedule: null }),
    );

    await new PlanningApi(async () => undefined, '/api/v1', request).week(
      SITE,
      '2026-11-23',
      signal,
    );

    expect(new Headers(requests[0]?.options.headers).has('authorization')).toBe(false);
    expect(requests[0]?.options.credentials).toBe('same-origin');
  });

  it('transmet la limite de la démonstration avec l’erreur (US-021)', async () => {
    const { request } = fakeFetch(() =>
      Response.json({ type: problemTypes.demoQuotaExceeded }, { status: 429 }),
    );
    const api = new PlanningApi(async () => undefined, '/api/v1', request);

    await expect(api.week(SITE, '2026-11-23', signal)).rejects.toMatchObject({
      status: 429,
      refusal: { kind: 'quota' },
    });
  });

  it('lit les sites de l’organisation avec le jeton et suit le curseur', async () => {
    const first = {
      id: SITE,
      code: 'DEMO',
      name: 'Entrepôt',
      timeZone: 'Europe/Paris',
      createdAt: CREATED_AT,
    };
    const second = { ...first, id: CURSOR, code: 'NORD' };
    const { requests, request } = fakeFetch((url) =>
      url.searchParams.has('cursor')
        ? Response.json({ items: [second], nextCursor: null })
        : Response.json({ items: [first], nextCursor: CURSOR }),
    );
    const api = new PlanningApi(async () => 'token', '/api/v1', request);

    await expect(api.listSites(signal)).resolves.toEqual([first, second]);
    expect(requests.map((sent) => sent.url.pathname)).toEqual(['/api/v1/sites', '/api/v1/sites']);
    expect(new Headers(requests[0]?.options.headers).get('authorization')).toBe('Bearer token');
    expect(requests[1]?.url.searchParams.get('cursor')).toBe(CURSOR);
  });

  it('parcourt toutes les pages des salariés du site', async () => {
    const first = '0190f0a0-0000-7000-8000-000000000041';
    const second = '0190f0a0-0000-7000-8000-000000000042';
    const { requests, request } = fakeFetch((url) => {
      if (url.searchParams.get('cursor') === CURSOR) {
        return Response.json({ items: [employee(second)], nextCursor: null });
      }
      return Response.json({ items: [employee(first)], nextCursor: CURSOR });
    });
    const api = new PlanningApi(async () => 'token', '/api/v1', request);

    const employees = await api.employees(SITE, signal);

    expect(employees.map((item) => item.id)).toEqual([first, second]);
    expect(requests.map((sent) => sent.url.searchParams.get('limit'))).toEqual(['100', '100']);
    expect(requests[1]?.url.searchParams.get('siteId')).toBe(SITE);
  });

  it('parcourt toutes les pages des compétences de l’organisation', async () => {
    const first = '0190f0a0-0000-7000-8000-0000000000c1';
    const second = '0190f0a0-0000-7000-8000-0000000000c2';
    const skill = (id: string, name: string) => ({ id, name, createdAt: '2026-11-01T08:00:00Z' });
    const { requests, request } = fakeFetch((url) => {
      if (url.searchParams.get('cursor') === CURSOR) {
        return Response.json({
          items: [skill(second, 'CACES R489 catégorie 5')],
          nextCursor: null,
        });
      }
      return Response.json({ items: [skill(first, 'CACES R489 catégorie 3')], nextCursor: CURSOR });
    });
    const api = new PlanningApi(async () => 'token', '/api/v1', request);

    const skills = await api.skills(signal);

    expect(skills.map((item) => item.name)).toEqual([
      'CACES R489 catégorie 3',
      'CACES R489 catégorie 5',
    ]);
    expect(requests.map((sent) => sent.url.pathname)).toEqual(['/api/v1/skills', '/api/v1/skills']);
  });

  it('lance une génération avec sa clé d’idempotence, pour le site et la semaine demandés', async () => {
    const { requests, request } = fakeFetch(() => new Response('{}', { status: 503 }));
    const api = new PlanningApi(async () => 'token', '/api/v1', request);

    await expect(
      api.start({ siteId: SITE, weekStartsOn: '2026-11-23' }, 'clé-A', signal),
    ).rejects.toEqual(new PlanningHttpError(503));

    const sent = requests[0];
    expect(sent?.options.method).toBe('POST');
    expect(new Headers(sent?.options.headers).get('idempotency-key')).toBe('clé-A');
    expect(JSON.parse(String(sent?.options.body))).toEqual({
      siteId: SITE,
      weekStartsOn: '2026-11-23',
    });
  });

  it('termine le suivi sans lire de flux quand la génération est déjà finie (204)', async () => {
    const { requests, request } = fakeFetch(() => new Response(null, { status: 204 }));
    const api = new PlanningApi(async () => 'token', '/api/v1', request);
    const receive = vi.fn();

    await api.follow(CURSOR, receive, signal);

    expect(requests[0]?.url.pathname).toBe(`/api/v1/schedule-generations/${CURSOR}/events`);
    expect(new Headers(requests[0]?.options.headers).get('accept')).toBe('text/event-stream');
    expect(receive).not.toHaveBeenCalled();
  });

  it('lit puis remplace les besoins de la semaine avec la révision lue (US-094)', async () => {
    const coverage = {
      siteId: SITE,
      weekStartsOn: '2026-11-23',
      needs: [],
      revision: 3,
      updatedAt: null,
    };
    const { requests, request } = fakeFetch(() => Response.json(coverage));
    const api = new PlanningApi(async () => 'token', '/api/v1', request);

    await expect(api.coverage(SITE, '2026-11-23', signal)).resolves.toEqual(coverage);
    await api.defineCoverage(SITE, '2026-11-23', { expectedRevision: 2, needs: [] }, signal);

    const [read, written] = requests;
    expect(read?.url.pathname).toBe('/api/v1/coverage-needs');
    expect(read?.url.searchParams.get('siteId')).toBe(SITE);
    expect(written?.url.search).toBe(read?.url.search);
    expect(written?.options.method).toBe('PUT');
    expect(new Headers(written?.options.headers).get('content-type')).toBe('application/json');
    expect(JSON.parse(String(written?.options.body))).toEqual({ expectedRevision: 2, needs: [] });
  });

  it('lit puis redéfinit les paramètres des règles du site (US-094)', async () => {
    const parameters = { siteId: SITE, rules: [], lockedRules: [], revision: 1, updatedAt: null };
    const { requests, request } = fakeFetch(() => Response.json(parameters));
    const api = new PlanningApi(async () => 'token', '/api/v1', request);
    const values = {
      REPOS_QUOTIDIEN_MIN: 660,
      DUREE_QUOTIDIENNE_MAX: 600,
      DUREE_HEBDOMADAIRE_MAX: 1800,
    };

    await expect(api.ruleParameters(SITE, signal)).resolves.toEqual(parameters);
    await api.defineRuleParameters(SITE, { expectedRevision: 0, values }, signal);

    expect(requests.map((sent) => sent.url.pathname)).toEqual([
      `/api/v1/sites/${SITE}/rule-parameters`,
      `/api/v1/sites/${SITE}/rule-parameters`,
    ]);
    expect(requests[1]?.options.method).toBe('PUT');
    expect(JSON.parse(String(requests[1]?.options.body))).toEqual({ expectedRevision: 0, values });
  });

  it('lit, déclare et supprime une absence (US-094)', async () => {
    const employeeId = '0190f0a0-0000-7000-8000-000000000042';
    const period = { startsAt: '2026-12-06T23:00:00Z', endsAt: '2026-12-07T23:00:00Z' };
    const absence = {
      id: '0190f0a0-0000-7000-8000-000000000051',
      employeeId,
      ...period,
      reason: 'LEAVE' as const,
      createdAt: '2026-12-10T12:00:00Z',
    };
    const week = { siteId: SITE, weekStartsOn: '2026-12-07', absences: [absence] };
    const valuations = { siteId: SITE, weekStartsOn: '2026-12-07', valuations: [] };
    const { requests, request } = fakeFetch(({ pathname }) => {
      if (pathname.endsWith(absence.id)) return new Response(null, { status: 204 });
      if (pathname.endsWith('/absence-valuations')) return Response.json(valuations);
      return Response.json(pathname.endsWith('/v1/absences') ? week : absence);
    });
    const api = new PlanningApi(async () => 'token', '/api/v1', request);

    await expect(api.absences(SITE, '2026-12-07', signal)).resolves.toEqual([absence]);
    await expect(api.absenceValuations(SITE, '2026-12-07', signal)).resolves.toEqual([]);
    const body = { ...period, reason: 'LEAVE' as const };
    await expect(api.declareAbsence(employeeId, body, signal)).resolves.toEqual(absence);
    await api.deleteAbsence(employeeId, absence.id, signal);

    expect(requests.map(({ url, options }) => [options.method ?? 'GET', url.pathname])).toEqual([
      ['GET', '/api/v1/absences'],
      ['GET', '/api/v1/absence-valuations'],
      ['POST', `/api/v1/employees/${employeeId}/absences`],
      ['DELETE', `/api/v1/employees/${employeeId}/absences/${absence.id}`],
    ]);
    expect(JSON.parse(String(requests[2]?.options.body))).toEqual(body);
  });

  it('redéfinit les horaires d’un créneau (US-094)', async () => {
    const slot = {
      id: '0190f0a0-0000-7000-8000-000000000011',
      siteId: SITE,
      label: 'Matin',
      startTime: '06:00',
      endTime: '14:20',
      break: { startTime: '10:00', durationMinutes: 20 },
      crossesMidnight: false,
      createdAt: '2026-12-01T12:00:00Z',
      revision: 2,
      updatedAt: '2026-12-10T12:00:00Z',
    };
    const { requests, request } = fakeFetch(() => Response.json(slot));
    const api = new PlanningApi(async () => 'token', '/api/v1', request);
    const { label, startTime, endTime } = slot;
    const body = { label, startTime, endTime, break: slot.break, expectedRevision: 1 };

    await expect(api.redefineShiftTemplate(SITE, slot.id, body, signal)).resolves.toEqual(slot);

    expect(requests[0]?.url.pathname).toBe(`/api/v1/sites/${SITE}/shift-templates/${slot.id}`);
    expect(requests[0]?.options.method).toBe('PUT');
    expect(JSON.parse(String(requests[0]?.options.body))).toEqual(body);
  });

  it('signale le statut HTTP d’un refus', async () => {
    const { request } = fakeFetch(() => new Response('{}', { status: 404 }));
    const api = new PlanningApi(async () => 'token', '/api/v1', request);

    await expect(api.site(SITE, signal)).rejects.toEqual(new PlanningHttpError(404));
  });
});
