import type { ScheduleGenerationV1 } from '@trame/shared/contracts/scheduling';
import type { PlanningCatalog } from '@trame/web/scheduling/data-access';
import { planningView, type PlanningView } from './planning-view';

const SITE = '0190f0a0-0000-7000-8000-000000000001';
const FORKLIFT = '0190f0a0-0000-7000-8000-000000000021';
const PICKER = '0190f0a0-0000-7000-8000-000000000022';
const RECEIVER = '0190f0a0-0000-7000-8000-000000000023';
const MORNING = '0190f0a0-0000-7000-8000-000000000011';
const AFTERNOON = '0190f0a0-0000-7000-8000-000000000012';
const NOON = '0190f0a0-0000-7000-8000-000000000013';
const CACES_1A = '0190f0a0-0000-7000-8000-0000000000c1';
const CACES_3 = '0190f0a0-0000-7000-8000-0000000000c3';
const CACES_5 = '0190f0a0-0000-7000-8000-0000000000c5';
const CAMILLE = '0190f0a0-0000-7000-8000-000000000041';
const INES = '0190f0a0-0000-7000-8000-000000000042';
const CHLOE = '0190f0a0-0000-7000-8000-000000000043';
const LUCAS = '0190f0a0-0000-7000-8000-000000000044';
const THEO = '0190f0a0-0000-7000-8000-000000000045';
const NADIA = '0190f0a0-0000-7000-8000-000000000046';

/** Créneaux types du site : Matin et Midi portent tous deux l'initiale M. */
const TEMPLATES = {
  [MORNING]: { start: '06:00', end: '13:20', effectiveMinutes: 420 },
  [AFTERNOON]: { start: '13:30', end: '20:50', effectiveMinutes: 420 },
  [NOON]: { start: '11:00', end: '15:00', effectiveMinutes: 240 },
} as const;

type TemplateId = keyof typeof TEMPLATES;

interface Need {
  date: string;
  template: TemplateId;
  positionId: string;
  required: number;
  assigned: string[];
}

/**
 * La semaine des scénarios d'US-071, tranche 2 : le samedi matin, 2 caristes sur 3 et les
 * autres postes couverts (5 sur 6) ; Chloé Perrin 3 fois préparatrice et 2 fois réceptionnaire ;
 * Théo Marchand une fois sur chacun de ces deux postes ; Nadia Guérin sans affectation.
 */
const NEEDS: Need[] = [
  { date: '2026-11-23', template: MORNING, positionId: FORKLIFT, required: 1, assigned: [CAMILLE] },
  { date: '2026-11-23', template: NOON, positionId: PICKER, required: 1, assigned: [LUCAS] },
  { date: '2026-11-24', template: MORNING, positionId: PICKER, required: 1, assigned: [CHLOE] },
  { date: '2026-11-24', template: AFTERNOON, positionId: PICKER, required: 1, assigned: [THEO] },
  { date: '2026-11-25', template: MORNING, positionId: PICKER, required: 1, assigned: [CHLOE] },
  { date: '2026-11-26', template: MORNING, positionId: RECEIVER, required: 1, assigned: [CHLOE] },
  { date: '2026-11-27', template: MORNING, positionId: RECEIVER, required: 1, assigned: [CHLOE] },
  {
    date: '2026-11-28',
    template: MORNING,
    positionId: FORKLIFT,
    required: 3,
    assigned: [CAMILLE, INES],
  },
  {
    date: '2026-11-28',
    template: MORNING,
    positionId: PICKER,
    required: 2,
    assigned: [CHLOE, LUCAS],
  },
  { date: '2026-11-28', template: MORNING, positionId: RECEIVER, required: 1, assigned: [THEO] },
];

function shiftOf(need: Need, index: number) {
  const template = TEMPLATES[need.template];
  return {
    id: `S${index}`,
    date: need.date,
    shiftTemplateId: need.template,
    positionId: need.positionId,
    startsAt: `${need.date}T${template.start}:00+01:00`,
    endsAt: `${need.date}T${template.end}:00+01:00`,
    effectiveMinutes: template.effectiveMinutes,
    requiredSkillIds: [],
    requiredCount: need.required,
  };
}

function employee(
  id: string,
  qualifications: { skillId: string; expiresOn: string | null }[],
  contract = { weeklyMinutesMin: 840, weeklyMinutesMax: 2100, absenceMinutes: 0 },
) {
  return { id, qualifications, contract, unavailabilities: [] };
}

const generation = {
  id: 'G',
  siteId: SITE,
  weekStartsOn: '2026-11-23',
  status: 'SUCCEEDED',
  problem: {
    siteId: SITE,
    weekStartsOn: '2026-11-23',
    timeZone: 'Europe/Paris',
    shifts: NEEDS.map(shiftOf),
    employees: [
      employee(CAMILLE, [
        { skillId: CACES_3, expiresOn: '2029-11-23' },
        { skillId: CACES_5, expiresOn: null },
      ]),
      employee(INES, [
        { skillId: CACES_5, expiresOn: null },
        { skillId: CACES_3, expiresOn: '2026-11-25' },
      ]),
      employee(CHLOE, [{ skillId: CACES_1A, expiresOn: null }]),
      employee(LUCAS, [{ skillId: CACES_1A, expiresOn: null }]),
      employee(THEO, [{ skillId: CACES_1A, expiresOn: null }]),
      employee(NADIA, [{ skillId: CACES_1A, expiresOn: '2026-11-20' }]),
    ],
    rules: [{ id: 'DUREE_HEBDOMADAIRE_MAX', maximumMinutes: 2880 }, { id: 'VOLUME_CONTRACTUEL' }],
  },
  excludedEmployees: [],
  absenceValuations: [],
  createdAt: '2026-11-24T19:04:40.000Z',
  finishedAt: '2026-11-24T19:05:22.665Z',
  outcome: {
    result: {
      status: 'FEASIBLE',
      schedule: {
        assignments: NEEDS.flatMap((need, index) =>
          need.assigned.map((employeeId) => ({ shiftId: `S${index}`, employeeId })),
        ),
      },
    },
    checkedRules: ['DUREE_HEBDOMADAIRE_MAX', 'VOLUME_CONTRACTUEL'],
    solveSeconds: 0.2,
  },
} as unknown as ScheduleGenerationV1;

function person(id: string, firstName: string, lastName: string) {
  return { id, firstName, lastName };
}

const catalog = {
  site: { id: SITE, name: 'Entrepôt de démonstration' },
  positions: [
    { id: FORKLIFT, name: 'Cariste' },
    { id: PICKER, name: 'Préparateur de commandes' },
    { id: RECEIVER, name: 'Réceptionnaire' },
  ],
  skills: [
    { id: CACES_1A, name: 'CACES R489 catégorie 1A' },
    { id: CACES_3, name: 'CACES R489 catégorie 3' },
    { id: CACES_5, name: 'CACES R489 catégorie 5' },
  ],
  shiftTemplates: [
    { id: MORNING, label: 'Matin' },
    { id: AFTERNOON, label: 'Après-midi' },
    { id: NOON, label: 'Midi' },
  ],
  employees: [
    person(CAMILLE, 'Camille', 'Laurent'),
    person(INES, 'Inès', 'Fabre'),
    person(CHLOE, 'Chloé', 'Perrin'),
    person(LUCAS, 'Lucas', 'Girard'),
    person(THEO, 'Théo', 'Marchand'),
    person(NADIA, 'Nadia', 'Guérin'),
  ],
} as unknown as PlanningCatalog;

describe('grille de la semaine (US-071, tranche 2)', () => {
  let view: PlanningView;

  beforeEach(() => {
    view = planningView(generation, catalog);
  });

  it('BDD : affiche les sept jours, avec la couverture de chaque créneau en tête et « Sans besoin » pour un jour vide', () => {
    const saturday = view.days.find((day) => day.date === '2026-11-28');
    const sunday = view.days.find((day) => day.date === '2026-11-29');

    expect(view.days.map((day) => day.abbreviation)).toEqual([
      'Lun.',
      'Mar.',
      'Mer.',
      'Jeu.',
      'Ven.',
      'Sam.',
      'Dim.',
    ]);
    expect(saturday?.slots).toEqual([
      {
        key: `2026-11-28/${MORNING}`,
        code: 'M',
        label: 'Matin',
        assigned: 5,
        required: 6,
        isShort: true,
        fillPercent: 83,
        ariaLabel: 'Matin : 5 places pourvues sur 6, 1 manquante',
      },
    ]);
    expect(sunday?.hasNeeds).toBe(false);
    expect(sunday?.slots).toEqual([]);
  });

  it('BDD : distingue deux créneaux d’un même jour qui portent les mêmes initiales', () => {
    const monday = view.days.find((day) => day.date === '2026-11-23');

    expect(monday?.slots.map((slot) => [slot.key, slot.code, slot.label])).toEqual([
      [`2026-11-23/${MORNING}`, 'M', 'Matin'],
      [`2026-11-23/${NOON}`, 'M', 'Midi'],
    ]);
  });

  it('BDD : groupe chaque salarié sous le poste qu’il occupe le plus, Sans affectation en dernier', () => {
    expect(view.groups.map((group) => [group.title, group.rows.map((row) => row.name)])).toEqual([
      ['Cariste', ['Camille Laurent', 'Inès Fabre']],
      ['Préparateur de commandes', ['Chloé Perrin', 'Lucas Girard', 'Théo Marchand']],
      ['Sans affectation', ['Nadia Guérin']],
    ]);
  });

  it('marque d’une étiquette le poste tenu hors du groupe du salarié', () => {
    const chloe = view.team.find((row) => row.name === 'Chloé Perrin');
    const tags = chloe?.cells.map((cells) => cells.map((cell) => cell.roleTag ?? '—'));

    expect(tags).toEqual([[], ['—'], ['—'], ['RÉC'], ['RÉC'], ['—'], []]);
  });

  it('BDD : relit l’échéance des habilitations dans la semaine affichée, avec le nom complet du catalogue', () => {
    const qualificationsOf = (name: string) =>
      view.team.find((row) => row.name === name)?.qualifications.map((entry) => entry.label);

    expect(qualificationsOf('Inès Fabre')).toEqual([
      'CACES R489 catégorie 3 jusqu’au mer. 25 inclus',
      'CACES R489 catégorie 5',
    ]);
    expect(qualificationsOf('Camille Laurent')).toEqual([
      'CACES R489 catégorie 3',
      'CACES R489 catégorie 5',
    ]);
    expect(qualificationsOf('Nadia Guérin')).toEqual(['CACES R489 catégorie 1A expirée']);
  });

  it('BDD : affiche l’heure réelle de fin d’un créneau', () => {
    const camille = view.team.find((row) => row.name === 'Camille Laurent');
    const lucas = view.team.find((row) => row.name === 'Lucas Girard');

    expect(camille?.cells[0]?.[0]?.compactHours).toBe('06–13:20');
    expect(lucas?.cells[0]?.[0]?.compactHours).toBe('11–15');
  });

  it('cale la bande d’heures sur le maximum hebdomadaire lu dans les règles de la génération', () => {
    const camille = view.team.find((row) => row.name === 'Camille Laurent');

    expect(camille?.band).toEqual({
      startPercent: 29.17,
      widthPercent: 43.75,
      markerPercent: 29.17,
      scaleLabel: 'Échelle de 0 à 48 h',
    });
  });

  it('BDD : donne pour la vue Par poste le jour, le créneau et le poste de chaque manque', () => {
    const gaps = view.coverageByDay
      .flatMap((day) => day.rows)
      .filter((row) => row.missing > 0)
      .map((row) => [row.dayLabel, row.shiftLabel, row.positionName, row.countLabel]);

    expect(gaps).toEqual([['Samedi 28', 'Matin', 'Cariste', '2 affectés sur 3 · 1 manquant']]);
  });
});
