import type { ScheduleGenerationV1 } from '@trame/shared/contracts/scheduling';
import type { PlanningCatalog } from '@trame/web/scheduling/data-access';

/*
 * Données des tests de la comparaison (US-095), écrites à la main : la semaine 50 du jeu de
 * démonstration (7 au 13 décembre 2026), 51 places, douze salariés, le planning de 14:02 et ceux
 * que la maquette validée recalcule. Les affectations nominatives sont illustratives, comme dans la
 * maquette : un planning conforme aux règles, qui donne les chiffres mesurés dans #123.
 */

export type Slot = 'morning' | 'afternoon';
export type Position = 'forkliftDriver' | 'orderPicker' | 'receiver';

/** Un besoin : un jour de la semaine (0 pour le lundi), un créneau, un poste. */
export interface Need {
  day: number;
  slot: Slot;
  position: Position;
  required: number;
}

export interface Assignment {
  person: Person;
  day: number;
  slot: Slot;
  position: Position;
}

const SITE = '0190f0a0-0000-7000-8000-000000000001';
const WEEK_STARTS_ON = '2026-12-07';
const FIRST_DAY_OF_MONTH = 7;
const EFFECTIVE_MINUTES = 420;
const FULL_TIME = { weeklyMinutesMin: 1680, weeklyMinutesMax: 2100, absenceMinutes: 0 };
const PART_TIME = { weeklyMinutesMin: 840, weeklyMinutesMax: 1260, absenceMinutes: 0 };

/** Deux créneaux de 7 h 20 d'amplitude, dont une pause de 20 min : 7 h effectives. */
const TEMPLATES = {
  morning: {
    id: '0190f0a0-0000-7000-8000-000000000011',
    label: 'Matin',
    from: '06:00',
    to: '13:20',
    pause: { from: '09:00', to: '09:20' },
  },
  afternoon: {
    id: '0190f0a0-0000-7000-8000-000000000012',
    label: 'Après-midi',
    from: '13:30',
    to: '20:50',
    pause: { from: '17:00', to: '17:20' },
  },
} as const;

const POSITIONS = {
  forkliftDriver: { id: '0190f0a0-0000-7000-8000-000000000021', name: 'Cariste' },
  orderPicker: { id: '0190f0a0-0000-7000-8000-000000000022', name: 'Préparateur de commandes' },
  receiver: { id: '0190f0a0-0000-7000-8000-000000000023', name: 'Réceptionnaire' },
} as const;

/** Le CACES R489 catégorie 3 des caristes ; celui d'Inès Fabre échoit le mercredi 9. */
export const FORKLIFT_LICENCE = '0190f0a0-0000-7000-8000-000000000031';
const INES_LICENCE_EXPIRES_ON = '2026-12-09';

/** Les sept règles de démonstration et leurs valeurs (cadrage §6). */
const RULES: ScheduleGenerationV1['problem']['rules'] = [
  { id: 'HABILITATION_REQUISE' },
  { id: 'UN_SEUL_SHIFT' },
  { id: 'REPOS_QUOTIDIEN_MIN', minimumMinutes: 660 },
  { id: 'DUREE_QUOTIDIENNE_MAX', maximumMinutes: 600 },
  { id: 'DUREE_HEBDOMADAIRE_MAX', maximumMinutes: 2880 },
  { id: 'VOLUME_CONTRACTUEL' },
  { id: 'INDISPONIBILITE' },
];

const PEOPLE = {
  camille: { id: '0190f0a0-0000-7000-8000-000000000041', name: 'Camille Laurent', partTime: false },
  yanis: { id: '0190f0a0-0000-7000-8000-000000000042', name: 'Yanis Morel', partTime: false },
  ines: { id: '0190f0a0-0000-7000-8000-000000000043', name: 'Inès Fabre', partTime: true },
  lucas: { id: '0190f0a0-0000-7000-8000-000000000044', name: 'Lucas Girard', partTime: false },
  sarah: { id: '0190f0a0-0000-7000-8000-000000000045', name: 'Sarah Benali', partTime: false },
  hugo: { id: '0190f0a0-0000-7000-8000-000000000046', name: 'Hugo Lemoine', partTime: false },
  lea: { id: '0190f0a0-0000-7000-8000-000000000047', name: 'Léa Rousseau', partTime: false },
  mehdi: { id: '0190f0a0-0000-7000-8000-000000000048', name: 'Mehdi Caron', partTime: false },
  chloe: { id: '0190f0a0-0000-7000-8000-000000000049', name: 'Chloé Perrin', partTime: false },
  nadia: { id: '0190f0a0-0000-7000-8000-000000000050', name: 'Nadia Guérin', partTime: false },
  julien: { id: '0190f0a0-0000-7000-8000-000000000051', name: 'Julien Faure', partTime: false },
  theo: { id: '0190f0a0-0000-7000-8000-000000000052', name: 'Théo Marchand', partTime: true },
} as const;

export type Person = keyof typeof PEOPLE;

const MONDAY = 0;
const SATURDAY = 5;

function need(day: number, slot: Slot, position: Position, required: number): Need {
  return { day, slot, position, required };
}

/** Un pic le lundi, un cariste l'après-midi le lundi, le mardi et le mercredi, trois le samedi matin. */
function demoNeeds(): Need[] {
  const needs = [
    need(MONDAY, 'morning', 'forkliftDriver', 2),
    need(MONDAY, 'morning', 'orderPicker', 4),
    need(MONDAY, 'morning', 'receiver', 1),
    need(MONDAY, 'afternoon', 'forkliftDriver', 1),
    need(MONDAY, 'afternoon', 'orderPicker', 3),
  ];
  for (let day = 1; day <= 4; day += 1) {
    needs.push(need(day, 'morning', 'forkliftDriver', 1));
    needs.push(need(day, 'morning', 'orderPicker', 3));
    needs.push(need(day, 'morning', 'receiver', 1));
    if (day <= 2) needs.push(need(day, 'afternoon', 'forkliftDriver', 1));
    needs.push(need(day, 'afternoon', 'orderPicker', 3));
  }
  needs.push(need(SATURDAY, 'morning', 'forkliftDriver', 3));
  needs.push(need(SATURDAY, 'morning', 'orderPicker', 2));
  needs.push(need(SATURDAY, 'morning', 'receiver', 1));
  return needs;
}

function workDays(person: Person, slot: Slot, position: Position, days: number[]): Assignment[] {
  return days.map((day) => ({ person, day, slot, position }));
}

/** Le planning de 14:02 : 50 places pourvues sur 51, 350 h ; le samedi matin, 2 caristes sur 3. */
function demoPlan(): Assignment[] {
  return [
    ...workDays('camille', 'morning', 'forkliftDriver', [0, 1, 3, 5]),
    ...workDays('yanis', 'morning', 'forkliftDriver', [0, 2, 4, 5]),
    ...workDays('ines', 'afternoon', 'forkliftDriver', [0, 1, 2]),
    ...workDays('lucas', 'morning', 'receiver', [0, 1, 2, 3, 4]),
    ...workDays('sarah', 'morning', 'orderPicker', [0, 1, 2, 4, 5]),
    ...workDays('hugo', 'afternoon', 'orderPicker', [0, 1, 2, 3, 4]),
    ...workDays('mehdi', 'afternoon', 'orderPicker', [0, 1, 2, 3, 4]),
    ...workDays('lea', 'morning', 'orderPicker', [0, 1, 3, 4]),
    ...workDays('chloe', 'morning', 'orderPicker', [0, 2, 3, 5]),
    ...workDays('julien', 'morning', 'orderPicker', [1, 2, 3, 4]),
    ...workDays('nadia', 'afternoon', 'orderPicker', [0, 1, 2]),
    ...workDays('nadia', 'morning', 'receiver', [5]),
    ...workDays('theo', 'morning', 'orderPicker', [0]),
    ...workDays('theo', 'afternoon', 'orderPicker', [3, 4]),
  ];
}

export const DEMO_NEEDS: readonly Need[] = demoNeeds();
export const DEMO_PLAN: readonly Assignment[] = demoPlan();

/** Les besoins de démonstration, un besoin changé ; `0` le supprime, un besoin nouveau s'ajoute. */
export function needsWith(changed: Need): Need[] {
  const needs = DEMO_NEEDS.filter((current) => !sameCell(current, changed));
  if (changed.required > 0) needs.push(changed);
  return needs;
}

/** Le planning de 14:02, sans ces affectations. */
export function planWithout(...removed: Assignment[]): Assignment[] {
  return DEMO_PLAN.filter((current) => !removed.some((gone) => sameAssignment(current, gone)));
}

export function personId(person: Person): string {
  return PEOPLE[person].id;
}

export function templateId(slot: Slot): string {
  return TEMPLATES[slot].id;
}

export function positionId(position: Position): string {
  return POSITIONS[position].id;
}

/**
 * Une génération de la semaine 50. Les identifiants de ses shifts commencent par `label` : deux
 * générations n'en partagent aucun, comme rien ne le garantit entre deux instantanés.
 */
export function demoGeneration(
  label: string,
  needs: readonly Need[] = DEMO_NEEDS,
  plan: readonly Assignment[] = DEMO_PLAN,
): ScheduleGenerationV1 {
  const shiftIds = new Map(needs.map((current, index) => [cellOf(current), `${label}/${index}`]));
  const assignments = plan.map((assignment) => ({
    shiftId: shiftIds.get(cellOf(assignment)) ?? `${label}/sans-besoin`,
    employeeId: personId(assignment.person),
  }));
  return {
    id: label,
    siteId: SITE,
    weekStartsOn: WEEK_STARTS_ON,
    status: 'SUCCEEDED',
    problem: {
      weekStartsOn: WEEK_STARTS_ON,
      timeZone: 'Europe/Paris',
      shifts: needs.map((current) => shiftOf(current, shiftIds.get(cellOf(current)) ?? label)),
      employees: Object.values(PEOPLE).map((person) => ({
        id: person.id,
        qualifications: qualificationsOf(person.id),
        unavailabilities: [],
        contract: { ...(person.partTime ? PART_TIME : FULL_TIME) },
      })),
      rules: RULES,
      objective: { mode: 'STANDARD' },
    },
    parameters: { timeLimitSeconds: 30, workers: 8, seed: 0 },
    excludedEmployees: [],
    absenceValuations: [],
    createdAt: '2026-12-10T13:00:00.000Z',
    finishedAt: '2026-12-10T13:02:00.000Z',
    outcome: {
      result: { status: 'OPTIMAL', schedule: { assignments, shortfalls: [] } },
      checkedRules: RULES.map((rule) => rule.id),
      solveSeconds: 1.8,
    },
  };
}

export const DEMO_CATALOG = {
  site: { id: SITE, name: 'Entrepôt de démonstration', timeZone: 'Europe/Paris' },
  positions: Object.values(POSITIONS),
  skills: [{ id: FORKLIFT_LICENCE, name: 'CACES R489 catégorie 3' }],
  shiftTemplates: Object.values(TEMPLATES).map((template) => ({
    ...template,
    startTime: template.from,
  })),
  employees: Object.values(PEOPLE).map((person) => {
    const [firstName, ...lastName] = person.name.split(' ');
    return { id: person.id, firstName, lastName: lastName.join(' ') };
  }),
} as unknown as PlanningCatalog;

function shiftOf(current: Need, id: string): ScheduleGenerationV1['problem']['shifts'][number] {
  const template = TEMPLATES[current.slot];
  const date = dateOf(current.day);
  return {
    id,
    date,
    shiftTemplateId: template.id,
    positionId: positionId(current.position),
    startsAt: `${date}T${template.from}:00+01:00`,
    endsAt: `${date}T${template.to}:00+01:00`,
    effectiveMinutes: EFFECTIVE_MINUTES,
    requiredSkillIds: current.position === 'forkliftDriver' ? [FORKLIFT_LICENCE] : [],
    requiredCount: current.required,
    breaks: [
      {
        startsAt: `${date}T${template.pause.from}:00+01:00`,
        endsAt: `${date}T${template.pause.to}:00+01:00`,
      },
    ],
  };
}

function qualificationsOf(employeeId: string) {
  const drivers: string[] = [PEOPLE.camille.id, PEOPLE.yanis.id, PEOPLE.ines.id];
  if (!drivers.includes(employeeId)) return [];
  const expiresOn = employeeId === PEOPLE.ines.id ? INES_LICENCE_EXPIRES_ON : null;
  return [{ skillId: FORKLIFT_LICENCE, expiresOn }];
}

export function dateOf(day: number): string {
  return `2026-12-${String(FIRST_DAY_OF_MONTH + day).padStart(2, '0')}`;
}

function cellOf(cell: Pick<Need, 'day' | 'slot' | 'position'>): string {
  return `${cell.day}/${cell.slot}/${cell.position}`;
}

function sameCell(left: Need, right: Need): boolean {
  return cellOf(left) === cellOf(right);
}

function sameAssignment(left: Assignment, right: Assignment): boolean {
  return left.person === right.person && cellOf(left) === cellOf(right);
}
