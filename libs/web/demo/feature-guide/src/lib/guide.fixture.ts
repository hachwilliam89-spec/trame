import type { ScheduleGenerationV1 } from '@trame/shared/contracts/scheduling';
import type { PlanningCatalog } from '@trame/web/scheduling/data-access';

export const SITE_ID = '0190f0a0-0000-7000-8000-0000000000d1';
export const MONDAY = '2026-12-28';
export const TUESDAY = '2026-12-29';
export const SATURDAY = '2027-01-02';

export const YANIS = 'employee-yanis';
export const CAMILLE = 'employee-camille';
export const INES = 'employee-ines';
const LUCAS = 'employee-lucas';

const FORKLIFT = 'position-forklift';
const PICKING = 'position-picking';
const MORNING = 'template-morning';
const AFTERNOON = 'template-afternoon';

export const TUESDAY_MORNING = 'forklift-tuesday-morning';
export const TUESDAY_AFTERNOON = 'forklift-tuesday-afternoon';
export const SATURDAY_MORNING = 'picking-saturday-morning';

export const catalog = {
  site: { id: SITE_ID, code: 'DEMO', name: 'Entrepôt de démonstration', timeZone: 'Europe/Paris' },
  positions: [
    { id: FORKLIFT, name: 'Cariste' },
    { id: PICKING, name: 'Préparateur de commandes' },
  ],
  skills: [],
  shiftTemplates: [
    { id: MORNING, label: 'Matin' },
    { id: AFTERNOON, label: 'Après-midi' },
  ],
  employees: [
    { id: LUCAS, firstName: 'Lucas', lastName: 'Girard' },
    { id: YANIS, firstName: 'Yanis', lastName: 'Morel' },
    { id: CAMILLE, firstName: 'Camille', lastName: 'Laurent' },
    { id: INES, firstName: 'Inès', lastName: 'Fabre' },
  ],
} as unknown as PlanningCatalog;

function shift(id: string, date: string, positionId: string, isMorning: boolean) {
  const [start, end] = isMorning ? ['06:00', '13:20'] : ['13:30', '20:50'];
  return {
    id,
    date,
    positionId,
    shiftTemplateId: isMorning ? MORNING : AFTERNOON,
    startsAt: `${date}T${start}:00+01:00`,
    endsAt: `${date}T${end}:00+01:00`,
    requiredCount: 1,
  };
}

interface GenerationOptions {
  id?: string;
  referenceGenerationId?: string;
  /** Salarié absent toute la journée du mardi. */
  absentEmployeeId?: string;
  /** `[créneau, salarié]`. */
  assignments: [string, string][];
  /** `[créneau, places vides]`. */
  missing?: [string, number][];
}

/** Un planning de trois créneaux : cariste mardi matin et après-midi, préparateur samedi matin. */
export function generation(options: GenerationOptions): ScheduleGenerationV1 {
  const absence = { startsAt: '2026-12-28T23:00:00Z', endsAt: '2026-12-29T23:00:00Z' };
  return {
    id: options.id ?? 'generation-1',
    siteId: SITE_ID,
    weekStartsOn: MONDAY,
    status: 'SUCCEEDED',
    referenceGenerationId: options.referenceGenerationId,
    excludedEmployees: [],
    absenceValuations: [],
    createdAt: '2026-12-26T08:00:00.000Z',
    problem: {
      weekStartsOn: MONDAY,
      timeZone: 'Europe/Paris',
      shifts: [
        shift(TUESDAY_AFTERNOON, TUESDAY, FORKLIFT, false),
        shift(TUESDAY_MORNING, TUESDAY, FORKLIFT, true),
        shift(SATURDAY_MORNING, SATURDAY, PICKING, true),
      ],
      employees: [LUCAS, YANIS, CAMILLE, INES].map((id) => ({
        id,
        qualifications: [],
        unavailabilities: id === options.absentEmployeeId ? [absence] : [],
        contract: { weeklyMinutesMin: 0, weeklyMinutesMax: 2100, absenceMinutes: 0 },
      })),
      rules: [],
    },
    outcome: {
      checkedRules: [],
      result: {
        status: 'OPTIMAL',
        schedule: {
          assignments: options.assignments.map(([shiftId, employeeId]) => ({
            shiftId,
            employeeId,
          })),
          shortfalls: (options.missing ?? []).map(([shiftId, count]) => ({
            shiftId,
            requiredCount: count,
            assignedCount: 0,
          })),
        },
      },
    },
  } as unknown as ScheduleGenerationV1;
}

/** Le planning de départ : Yanis tient le mardi matin, une place manque samedi matin. */
export const initialPlan = generation({
  assignments: [
    [TUESDAY_MORNING, YANIS],
    [TUESDAY_AFTERNOON, CAMILLE],
  ],
  missing: [[SATURDAY_MORNING, 1]],
});

/** Yanis absent : Camille passe au matin, Inès prend l'après-midi. */
export const repairedPlan = generation({
  id: 'generation-2',
  referenceGenerationId: 'generation-1',
  absentEmployeeId: YANIS,
  assignments: [
    [TUESDAY_MORNING, CAMILLE],
    [TUESDAY_AFTERNOON, INES],
  ],
  missing: [[SATURDAY_MORNING, 1]],
});

/** Yanis absent, et personne pour le remplacer. */
export const incompletePlan = generation({
  id: 'generation-2',
  referenceGenerationId: 'generation-1',
  absentEmployeeId: YANIS,
  assignments: [[TUESDAY_AFTERNOON, CAMILLE]],
  missing: [
    [TUESDAY_MORNING, 1],
    [SATURDAY_MORNING, 1],
  ],
});
