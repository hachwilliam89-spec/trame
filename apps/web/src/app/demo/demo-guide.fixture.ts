import type { SiteRuleParametersV1 } from '@trame/shared/contracts/rules';
import type { ScheduleGenerationV1 } from '@trame/shared/contracts/scheduling';
import type { AbsenceV1 } from '@trame/shared/contracts/staff';
import type { PlanningGateway, ScenarioGateway } from '@trame/web/scheduling/data-access';

export const SITE = '0190f0a0-0000-7000-8000-0000000000d1';
export const RENEWED_SITE = '0190f0a0-0000-7000-8000-0000000000d2';
export const MONDAY = '2026-12-28';
export const BEFORE = '019b0a10-0000-7000-8000-0000000000a1';
export const AFTER = '019b0a10-0000-7000-8000-0000000000b2';
export const YANIS = '0190f0a0-0000-7000-8000-000000000042';

const TUESDAY = '2026-12-29';
const SATURDAY = '2027-01-02';
const MORNING = '0190f0a0-0000-7000-8000-000000000011';
const FORKLIFT = '0190f0a0-0000-7000-8000-000000000021';
const CAMILLE = '0190f0a0-0000-7000-8000-000000000041';
const TUESDAY_SHIFT = 'mardi-matin';
const SATURDAY_SHIFT = 'samedi-matin';
const CREATED_AT = '2026-12-26T08:00:00.000Z';
const LEGAL_MINUTES = [
  ['REPOS_QUOTIDIEN_MIN', 660, 'MINIMUM'],
  ['DUREE_QUOTIDIENNE_MAX', 600, 'MAXIMUM'],
  ['DUREE_HEBDOMADAIRE_MAX', 2880, 'MAXIMUM'],
] as const;

type Replacement = 'found' | 'none';

function shift(id: string, date: string) {
  return {
    id,
    date,
    shiftTemplateId: MORNING,
    positionId: FORKLIFT,
    startsAt: `${date}T06:00:00+01:00`,
    endsAt: `${date}T13:20:00+01:00`,
    effectiveMinutes: 420,
    requiredSkillIds: [],
    requiredCount: 1,
    breaks: [{ startsAt: `${date}T10:00:00+01:00`, endsAt: `${date}T10:20:00+01:00` }],
  };
}

function employee(id: string, isAbsent: boolean) {
  const absence = { startsAt: '2026-12-28T23:00:00Z', endsAt: '2026-12-29T23:00:00Z' };
  return {
    id,
    qualifications: [],
    contract: { weeklyMinutesMin: 0, weeklyMinutesMax: 2100, absenceMinutes: 0 },
    unavailabilities: isAbsent ? [absence] : [],
  };
}

/** Yanis tient le mardi matin et une place manque le samedi ; ensuite, Yanis est absent. */
function plan(siteId: string, version: 'initial' | Replacement): ScheduleGenerationV1 {
  const isInitial = version === 'initial';
  const saturday = { shiftId: SATURDAY_SHIFT, requiredCount: 1, assignedCount: 0 };
  const tuesday = { ...saturday, shiftId: TUESDAY_SHIFT };
  const replacement = { shiftId: TUESDAY_SHIFT, employeeId: isInitial ? YANIS : CAMILLE };
  return {
    id: isInitial ? BEFORE : AFTER,
    siteId,
    weekStartsOn: MONDAY,
    status: 'SUCCEEDED',
    ...(isInitial ? {} : { referenceGenerationId: BEFORE }),
    problem: {
      weekStartsOn: MONDAY,
      timeZone: 'Europe/Paris',
      shifts: [shift(TUESDAY_SHIFT, TUESDAY), shift(SATURDAY_SHIFT, SATURDAY)],
      employees: [employee(CAMILLE, false), employee(YANIS, !isInitial)],
      rules: [
        { id: 'REPOS_QUOTIDIEN_MIN', minimumMinutes: 660 },
        { id: 'DUREE_QUOTIDIENNE_MAX', maximumMinutes: 600 },
        { id: 'DUREE_HEBDOMADAIRE_MAX', maximumMinutes: 2880 },
      ],
      objective: { mode: 'STANDARD' },
    },
    parameters: { timeLimitSeconds: 30, workers: 8, seed: 0 },
    excludedEmployees: [],
    absenceValuations: [],
    createdAt: CREATED_AT,
    finishedAt: CREATED_AT,
    outcome: {
      result: {
        status: 'OPTIMAL',
        schedule: {
          assignments: version === 'none' ? [] : [replacement],
          shortfalls: version === 'none' ? [tuesday, saturday] : [saturday],
        },
      },
      checkedRules: ['REPOS_QUOTIDIEN_MIN'],
      solveSeconds: 0.2,
    },
  } as unknown as ScheduleGenerationV1;
}

function ruleParameters(siteId: string): SiteRuleParametersV1 {
  const rules = LEGAL_MINUTES.map(([id, minutes, legalLimitKind]) => ({
    id,
    label: id,
    minutes,
    minimumMinutes: minutes,
    maximumMinutes: minutes,
    legalLimitMinutes: minutes,
    legalLimitKind,
    legalReference: 'C. trav.',
  }));
  return { siteId, rules, lockedRules: [], revision: 0, updatedAt: null } as never;
}

const morningTemplate = {
  id: MORNING,
  label: 'Matin',
  startTime: '06:00',
  endTime: '13:20',
  break: { startTime: '10:00', durationMinutes: 20 },
  revision: 1,
};

/** Ce que ces parcours lisent sans jamais le modifier. */
const unchangedData = {
  positions: async () => [{ id: FORKLIFT, name: 'Cariste' }],
  skills: async () => [],
  shiftTemplates: async () => [morningTemplate],
  employees: async () => [
    { id: CAMILLE, firstName: 'Camille', lastName: 'Laurent' },
    { id: YANIS, firstName: 'Yanis', lastName: 'Morel' },
  ],
  coverage: async (siteId: string) => ({
    siteId,
    weekStartsOn: MONDAY,
    needs: [TUESDAY, SATURDAY].map((date) => ({
      date,
      shiftTemplateId: MORNING,
      positionId: FORKLIFT,
      requiredCount: 1,
    })),
    revision: 1,
    updatedAt: null,
  }),
  defineCoverage: vi.fn(),
  ruleParameters: async (siteId: string) => ruleParameters(siteId),
  defineRuleParameters: vi.fn(),
};

/** API simulée de la démonstration : elle garde les absences déclarées, comme la vraie. */
export function fakeDemoApi() {
  let absences: AbsenceV1[] = [];
  let replacement: Replacement = 'found';
  let calculated: ScheduleGenerationV1 | undefined;
  let siteName = 'Entrepôt de démonstration';
  const api = {
    listSites: async () => [],
    site: async (id: string) => ({ id, code: 'DEMO', name: siteName, timeZone: 'Europe/Paris' }),
    ...unchangedData,
    week: async (siteId: string) => {
      const latest = calculated ?? plan(siteId, 'initial');
      return { latestAttempt: latest, latestSchedule: latest };
    },
    generation: async (id: string) => plan(SITE, id === BEFORE ? 'initial' : replacement),
    start: vi.fn(async () => {
      calculated = plan(SITE, replacement);
      return calculated;
    }),
    follow: async () => undefined,
    absences: async () => absences,
    absenceValuations: async () => [],
    declareAbsence: vi.fn<ScenarioGateway['declareAbsence']>(async (employeeId, request) => {
      const absence = { id: 'absence-1', employeeId, ...request, createdAt: CREATED_AT };
      absences = [...absences, absence];
      return absence;
    }),
    deleteAbsence: vi.fn(async () => {
      absences = [];
    }),
    redefineShiftTemplate: vi.fn(),
  };
  return {
    gateway: api as unknown as PlanningGateway & ScenarioGateway,
    start: api.start,
    declareAbsence: api.declareAbsence,
    findNobody: () => (replacement = 'none'),
    importWarehouse: () => (siteName = 'Entrepôt importé'),
    /** Un nouvel entrepôt, avec son planning de départ. */
    resetWarehouse: () => {
      absences = [];
      calculated = undefined;
      siteName = 'Entrepôt de démonstration';
    },
  };
}
