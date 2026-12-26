import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { WebSession } from '@trame/web/auth/data-access';
import type { SiteRuleParametersV1 } from '@trame/shared/contracts/rules';
import type { ShiftTemplateV1 } from '@trame/shared/contracts/organization';
import type { ScheduleGenerationV1 } from '@trame/shared/contracts/scheduling';
import type { AbsenceV1 } from '@trame/shared/contracts/staff';
import {
  PlanningHttpError,
  PlanningState,
  ScenarioState,
  type PlanningGateway,
  type ScenarioGateway,
} from '@trame/web/scheduling/data-access';
import { PlanningPage } from '@trame/web/scheduling/feature-planning';
import { unreadAdjustments } from './unread-adjustments.fixture';

const SITE = '0190f0a0-0000-7000-8000-0000000000d1';
const MONDAY = '2026-12-07';
const SATURDAY = '2026-12-12';
const MORNING = '0190f0a0-0000-7000-8000-000000000011';
const FORKLIFT = '0190f0a0-0000-7000-8000-000000000021';
const PICKING = '0190f0a0-0000-7000-8000-000000000022';
const CAMILLE = '0190f0a0-0000-7000-8000-000000000041';
const YANIS = '0190f0a0-0000-7000-8000-000000000042';
const ADDRESS = `/planning?site=${SITE}&semaine=${MONDAY}`;
const manager = { subject: 'manager-A', organizationId: 'org-A', roles: ['manager'] };
const LEGAL_MINUTES = {
  REPOS_QUOTIDIEN_MIN: 660,
  DUREE_QUOTIDIENNE_MAX: 600,
  DUREE_HEBDOMADAIRE_MAX: 2880,
};

type ResultStatus = 'OPTIMAL' | 'INFEASIBLE' | 'UNKNOWN' | 'CANCELLED';

@Component({ template: 'Comparaison' })
class ComparisonStub {}

function need(date: string, positionId: string, requiredCount: number) {
  return { date, shiftTemplateId: MORNING, positionId, requiredCount };
}

/** Une génération finie à 14 h 02 : 3 caristes et 2 préparateurs requis le samedi matin. */
function generation(
  id: string,
  status: ResultStatus = 'OPTIMAL',
  referenceGenerationId?: string,
): ScheduleGenerationV1 {
  const shifts = [
    need(MONDAY, FORKLIFT, 1),
    need(SATURDAY, FORKLIFT, 3),
    need(SATURDAY, PICKING, 2),
  ];
  const schedule = {
    assignments: [{ shiftId: 'shift-0', employeeId: CAMILLE }],
    shortfalls: [],
  };
  return {
    id,
    siteId: SITE,
    weekStartsOn: MONDAY,
    status: 'SUCCEEDED',
    ...(referenceGenerationId === undefined ? {} : { referenceGenerationId }),
    problem: {
      weekStartsOn: MONDAY,
      timeZone: 'Europe/Paris',
      shifts: shifts.map((shift, index) => ({
        ...shift,
        id: `shift-${index}`,
        startsAt: `${shift.date}T06:00:00+01:00`,
        endsAt: `${shift.date}T13:20:00+01:00`,
        effectiveMinutes: 420,
        requiredSkillIds: [],
      })),
      employees: [CAMILLE, YANIS].map((employeeId) => ({
        id: employeeId,
        qualifications: [],
        contract: { weeklyMinutesMin: 0, weeklyMinutesMax: 2100, absenceMinutes: 0 },
        unavailabilities: [],
      })),
      rules: [
        { id: 'REPOS_QUOTIDIEN_MIN', minimumMinutes: 660 },
        { id: 'DUREE_QUOTIDIENNE_MAX', maximumMinutes: 600 },
        { id: 'DUREE_HEBDOMADAIRE_MAX', maximumMinutes: 2880 },
      ],
      objective: { mode: 'STANDARD' },
    },
    excludedEmployees: [],
    absenceValuations: [],
    createdAt: '2026-12-10T13:00:00.000Z',
    finishedAt: '2026-12-10T13:02:00.000Z',
    outcome: {
      result: { status, schedule: status === 'OPTIMAL' ? schedule : null },
      checkedRules: ['REPOS_QUOTIDIEN_MIN'],
      solveSeconds: 0.2,
    },
  } as unknown as ScheduleGenerationV1;
}

function ruleParameters(minutes: Record<string, number>, revision: number): SiteRuleParametersV1 {
  const rule = (id: string, minimum: number, maximum: number, legal: number, kind: string) => ({
    id,
    label: id,
    minutes: minutes[id],
    minimumMinutes: minimum,
    maximumMinutes: maximum,
    legalLimitMinutes: legal,
    legalLimitKind: kind,
    legalReference: 'C. trav. art. L3131-1',
  });
  return {
    siteId: SITE,
    rules: [
      rule('REPOS_QUOTIDIEN_MIN', 660, 780, 660, 'MINIMUM'),
      rule('DUREE_QUOTIDIENNE_MAX', 420, 600, 600, 'MAXIMUM'),
      rule('DUREE_HEBDOMADAIRE_MAX', 1680, 2880, 2880, 'MAXIMUM'),
    ],
    lockedRules: ['UN_SEUL_SHIFT'],
    revision,
    updatedAt: null,
  } as unknown as SiteRuleParametersV1;
}

/** API simulée : elle garde ce qui est enregistré, comme la vraie. */
function fakeApi() {
  let coverage = {
    siteId: SITE,
    weekStartsOn: MONDAY,
    needs: [need(MONDAY, FORKLIFT, 1), need(SATURDAY, FORKLIFT, 3), need(SATURDAY, PICKING, 2)],
    revision: 1,
    updatedAt: null,
  };
  let parameters = ruleParameters(LEGAL_MINUTES, 0);
  let absences: AbsenceV1[] = [];
  let morning = {
    id: MORNING,
    siteId: SITE,
    label: 'Matin',
    startTime: '06:00',
    endTime: '13:20',
    break: { startTime: '10:00', durationMinutes: 20 },
    revision: 1,
  } as ShiftTemplateV1;
  return {
    site: vi.fn(async () => ({
      id: SITE,
      name: 'Entrepôt de démonstration',
      timeZone: 'Europe/Paris',
    })),
    positions: vi.fn(async () => [
      { id: FORKLIFT, name: 'Cariste' },
      { id: PICKING, name: 'Préparateur de commandes' },
    ]),
    skills: vi.fn(async () => []),
    shiftTemplates: vi.fn<ScenarioGateway['shiftTemplates']>(async () => [morning]),
    redefineShiftTemplate: vi.fn<ScenarioGateway['redefineShiftTemplate']>(
      async (_site, _id, { expectedRevision, ...hours }) => {
        morning = { ...morning, ...hours, revision: expectedRevision + 1 };
        return morning;
      },
    ),
    absences: vi.fn<ScenarioGateway['absences']>(async () => absences),
    absenceValuations: vi.fn<ScenarioGateway['absenceValuations']>(async () => []),
    declareAbsence: vi.fn<ScenarioGateway['declareAbsence']>(async (employeeId, request) => {
      const createdAt = '2026-12-10T14:00:00.000Z';
      const id = `absence-${absences.length + 1}`;
      const absence: AbsenceV1 = { id, employeeId, ...request, createdAt };
      absences = [...absences, absence];
      return absence;
    }),
    deleteAbsence: vi.fn<ScenarioGateway['deleteAbsence']>(async (_employeeId, absenceId) => {
      absences = absences.filter(({ id }) => id !== absenceId);
    }),
    employees: vi.fn(async () => [
      { id: CAMILLE, firstName: 'Camille', lastName: 'Laurent' },
      { id: YANIS, firstName: 'Yanis', lastName: 'Morel' },
    ]),
    week: vi.fn(async () => ({
      latestAttempt: generation('A') as ScheduleGenerationV1 | null,
      latestSchedule: generation('A') as ScheduleGenerationV1 | null,
    })),
    generation: vi.fn(async () => generation('A')),
    start: vi.fn(async (_request: unknown, _key: string) => generation('B', 'OPTIMAL', 'A')),
    follow: vi.fn(async () => undefined),
    coverage: vi.fn<ScenarioGateway['coverage']>(async () => coverage),
    defineCoverage: vi.fn<ScenarioGateway['defineCoverage']>(async (_site, _week, request) => {
      const needs = request.needs.filter((current) => current.requiredCount > 0);
      coverage = { ...coverage, needs, revision: coverage.revision + 1 };
      return coverage;
    }),
    ruleParameters: vi.fn<ScenarioGateway['ruleParameters']>(async () => parameters),
    defineRuleParameters: vi.fn<ScenarioGateway['defineRuleParameters']>(async (_site, request) => {
      parameters = ruleParameters(request.values, parameters.revision + 1);
      return parameters;
    }),
  };
}

describe('Panneau « Modifier le scénario » (US-094)', () => {
  let api: ReturnType<typeof fakeApi>;
  let harness: RouterTestingHarness;
  let page: HTMLElement;

  beforeEach(async () => {
    api = fakeApi();
    const planning = new PlanningState(api as unknown as PlanningGateway, () => 'clé');
    const scenario = new ScenarioState(api);
    await planning.identify(manager);
    await scenario.identify(manager);
    await TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'planning', component: PlanningPage },
          { path: 'planning/comparaison', component: ComparisonStub },
        ]),
        { provide: WebSession, useValue: { identity: signal(undefined) } },
        unreadAdjustments(),
        { provide: PlanningState, useValue: planning },
        { provide: ScenarioState, useValue: scenario },
      ],
    }).compileComponents();
  });

  async function openPage(): Promise<void> {
    harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(ADDRESS);
    page = harness.routeNativeElement as HTMLElement;
    document.body.append(harness.fixture.nativeElement);
    await settle();
  }

  afterEach(() => harness?.fixture.nativeElement.remove());

  /** Laisse les réponses simulées arriver, puis le rendu se faire. */
  async function settle(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve));
    await harness.fixture.whenStable();
  }

  /** Ouvre le panneau, puis l'un de ses onglets. */
  async function openPanel(tab = 'Besoins'): Promise<HTMLElement> {
    await openPage();
    await click(button(page, 'Modifier le scénario'));
    if (page.querySelector('.scenario-tabs') !== null) await click(button(panel(), tab));
    return panel();
  }

  /** Le champ dont le libellé contient ce texte. */
  function field(root: ParentNode, label: string): HTMLInputElement | HTMLSelectElement {
    const found = Array.from(root.querySelectorAll('label')).find((candidate) =>
      text(candidate).startsWith(label),
    );
    const control = found?.control as HTMLInputElement | HTMLSelectElement | null | undefined;
    assert.isOk(control, `Champ « ${label} » introuvable`);
    return control;
  }

  async function enter(root: ParentNode, label: string, value: string): Promise<void> {
    const control = field(root, label);
    control.value = value;
    control.dispatchEvent(new Event('input', { bubbles: true }));
    control.dispatchEvent(new Event('change', { bubbles: true }));
    await settle();
  }

  async function declareYanisAbsence(): Promise<void> {
    await enter(panel(), 'Salarié', YANIS);
    await click(button(panel(), 'Déclarer l’absence'));
  }

  function morningSlot(): HTMLElement {
    const found = panel().querySelector<HTMLElement>('[role="group"][aria-label="Matin"]');
    assert.isNotNull(found, 'Créneau du matin introuvable');
    return found;
  }

  async function endMorningAt(time: string): Promise<void> {
    await enter(morningSlot(), 'Fin', time);
    await click(button(morningSlot(), 'Enregistrer les horaires'));
  }

  function panel(): HTMLElement {
    const found = page.querySelector<HTMLElement>('tr-scenario-panel');
    assert.isNotNull(found, 'Panneau absent');
    return found;
  }

  function text(element: Element | null | undefined): string {
    return (element?.textContent ?? '').replace(/\s+/g, ' ').trim();
  }

  function button(root: ParentNode, name: string): HTMLButtonElement {
    const found = Array.from(root.querySelectorAll('button')).find((candidate) => {
      return (candidate.getAttribute('aria-label') ?? text(candidate)) === name;
    });
    assert.isDefined(found, `Bouton « ${name} » introuvable`);
    return found;
  }

  function stepper(name: string): HTMLElement {
    const found = panel().querySelector<HTMLElement>(`[role="group"][aria-label="${name}"]`);
    assert.isNotNull(found, `Réglage « ${name} » introuvable`);
    return found;
  }

  async function click(element: HTMLElement): Promise<void> {
    element.click();
    await settle();
  }

  async function removeOneForkliftDriver(): Promise<void> {
    await click(button(panel(), 'Samedi 12'));
    await click(button(stepper('Cariste, Matin, sam. 12'), 'Retirer une personne'));
  }

  function modifications(): string[] {
    return Array.from(panel().querySelectorAll('.scenario-modifications li span')).map(text);
  }

  it('BDD « Réduire un besoin » : enregistré sans autre action, listé, et le planning est à recalculer', async () => {
    await openPanel();
    expect(text(panel())).toContain('Aucune modification depuis le calcul de 14 h 02');

    await removeOneForkliftDriver();

    expect(api.defineCoverage).toHaveBeenCalledOnce();
    expect(modifications()).toEqual(['Cariste, sam. 12 matin : 3 → 2']);
    expect(text(panel())).toContain('1 modification depuis le calcul de 14 h 02');
    expect(text(stepper('Cariste, Matin, sam. 12').querySelector('output'))).toBe('2');
    expect(text(page.querySelector('.attempt'))).toContain('À recalculer');
    expect(page.querySelector('.week-grid')).not.toBeNull();
  });

  it('BDD « Durcir une règle » : 48 h → 30 h', async () => {
    await openPanel();
    await click(button(panel(), 'Règles'));

    for (let hour = 48; hour > 30; hour -= 1) {
      await click(button(stepper('Durée maximale par semaine'), 'Diminuer'));
    }

    expect(modifications()).toEqual(['Durée maximale par semaine : 48 h → 30 h']);
  });

  it('BDD « Une règle ne devient jamais plus souple que la loi »', async () => {
    await openPanel();
    await click(button(panel(), 'Règles'));

    const rest = stepper('Repos entre deux journées');
    expect(button(rest, 'Diminuer').getAttribute('aria-disabled')).toBe('true');
    await click(button(rest, 'Diminuer'));

    expect(api.defineRuleParameters).not.toHaveBeenCalled();
    expect(text(panel())).toContain('Loi : 11 h au moins (C. trav. art. L3131-1)');
  });

  it('BDD « Rétablir une modification » : la valeur du planning affiché revient', async () => {
    await openPanel();
    await removeOneForkliftDriver();

    await click(button(panel(), 'Rétablir : Cariste, sam. 12 matin : 3 → 2'));

    expect(modifications()).toEqual([]);
    expect(text(stepper('Cariste, Matin, sam. 12').querySelector('output'))).toBe('3');
    expect(document.activeElement?.className).toBe('scenario-count');
  });

  it('BDD « Une valeur remise à la main ne compte plus »', async () => {
    await openPanel();
    await removeOneForkliftDriver();

    await click(button(stepper('Cariste, Matin, sam. 12'), 'Ajouter une personne'));

    expect(modifications()).toEqual([]);
    expect(text(page.querySelector('.attempt'))).toBe('Planning proposé.');
  });

  it('BDD « Les modifications survivent au rechargement » : annoncées sans ouvrir le panneau', async () => {
    api.coverage.mockResolvedValue({
      siteId: SITE,
      weekStartsOn: MONDAY,
      needs: [need(MONDAY, FORKLIFT, 2), need(SATURDAY, FORKLIFT, 2), need(SATURDAY, PICKING, 2)],
      revision: 3,
      updatedAt: null,
    });

    await openPage();

    expect(text(page.querySelector('.attempt p'))).toBe(
      'À recalculer. Ce planning date de 14 h 02, avant vos 2 modifications.',
    );
  });

  it('BDD « Optimiser » : part du planning affiché, bloque les réglages, puis ouvre la comparaison', async () => {
    let finish: (value: ScheduleGenerationV1) => void = () => undefined;
    api.start.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    await openPanel();
    await removeOneForkliftDriver();

    await click(button(panel(), 'Optimiser'));

    expect(api.start).toHaveBeenCalledWith(
      { siteId: SITE, weekStartsOn: MONDAY, referenceGenerationId: 'A' },
      'clé',
      expect.any(AbortSignal),
    );
    expect(button(panel(), 'Calcul en cours…').disabled).toBe(true);
    await click(button(stepper('Cariste, Matin, sam. 12'), 'Retirer une personne'));
    expect(api.defineCoverage).toHaveBeenCalledTimes(1);
    expect(button(panel(), 'Rétablir : Cariste, sam. 12 matin : 3 → 2').disabled).toBe(true);

    finish(generation('B', 'OPTIMAL', 'A'));
    await settle();

    expect(TestBed.inject(Router).url).toBe('/planning/comparaison?avant=A&apres=B');
  });

  it('BDD « Rien à recalculer » : Optimiser est indisponible', async () => {
    await openPanel();

    expect(button(panel(), 'Optimiser').disabled).toBe(true);
    expect(page.querySelector('.attempt button')).toBeNull();
  });

  it.each([
    ['INFEASIBLE', 'aucun planning ne respecte les règles'],
    ['UNKNOWN', 'délai atteint sans solution'],
    ['CANCELLED', 'le calcul a été annulé'],
  ] as const)(
    'BDD « Aucun planning possible », « Délai atteint ou calcul annulé » (%s) : issue dite telle quelle, planning et modifications gardés',
    async (status, sentence) => {
      api.start.mockResolvedValueOnce(generation('B', status, 'A'));
      await openPanel();
      await removeOneForkliftDriver();

      await click(button(panel(), 'Optimiser'));

      const outcome = text(panel().querySelector('.scenario-outcome'));
      expect(outcome).toContain(sentence);
      expect(outcome).toContain('Vos modifications sont conservées.');
      expect(modifications()).toEqual(['Cariste, sam. 12 matin : 3 → 2']);
      expect(page.querySelector('.week-grid')).not.toBeNull();
      expect(TestBed.inject(Router).url).toBe(ADDRESS);
    },
  );

  it('BDD « Rien à recalculer » : panneau fermé, un calcul sans planning ne se relance pas non plus sans modification', async () => {
    api.start.mockResolvedValueOnce(generation('B', 'INFEASIBLE', 'A'));
    await openPanel();
    await removeOneForkliftDriver();
    await click(button(panel(), 'Optimiser'));

    await click(button(panel(), 'Fermer'));
    expect(button(page, 'Relancer le calcul').disabled).toBe(false);

    await click(button(page, 'Modifier le scénario'));
    await click(button(panel(), 'Rétablir : Cariste, sam. 12 matin : 3 → 2'));
    expect(button(panel(), 'Optimiser').disabled).toBe(true);
    await click(button(panel(), 'Fermer'));

    expect(page.querySelector('.attempt button')).toBeNull();
    expect(text(page.querySelector('.attempt'))).toContain(
      'Modifiez une donnée pour relancer le moteur.',
    );
  });

  it('BDD « Semaine sans aucun besoin » : panneau fermé, le premier calcul dit aussi son motif', async () => {
    api.week.mockResolvedValue({ latestAttempt: null, latestSchedule: null });
    api.coverage.mockResolvedValue({
      siteId: SITE,
      weekStartsOn: MONDAY,
      needs: [],
      revision: 2,
      updatedAt: null,
    });
    await openPage();

    expect(page.querySelector('.attempt button')).toBeNull();
    expect(text(page.querySelector('.attempt'))).toContain('Aucun besoin à couvrir cette semaine');
  });

  it('laisse lancer le premier calcul quand les données modifiables ne se lisent pas', async () => {
    api.week.mockResolvedValue({ latestAttempt: null, latestSchedule: null });
    api.coverage.mockRejectedValue(new TypeError('Failed to fetch'));
    await openPage();

    expect(button(page, 'Générer le planning').disabled).toBe(false);
  });

  it('revient au planning d’après à l’ouverture : les modifications se comparent à lui', async () => {
    const latest = generation('B', 'OPTIMAL', 'A');
    api.week.mockResolvedValue({ latestAttempt: latest, latestSchedule: latest });
    await openPage();
    await click(button(page, 'Avant'));
    expect(button(page, 'Avant').getAttribute('aria-pressed')).toBe('true');

    await click(button(page, 'Modifier le scénario'));
    expect(page.querySelector('.version-switch')).toBeNull();

    await click(button(panel(), 'Fermer'));
    expect(button(page, 'Après').getAttribute('aria-pressed')).toBe('true');
  });

  it('BDD « Modification faite ailleurs entre-temps » : relit, n’écrase rien, propose de remettre', async () => {
    await openPanel();
    api.defineCoverage.mockRejectedValueOnce(new PlanningHttpError(409));
    api.coverage.mockResolvedValueOnce({
      siteId: SITE,
      weekStartsOn: MONDAY,
      needs: [need(MONDAY, FORKLIFT, 1), need(SATURDAY, FORKLIFT, 4), need(SATURDAY, PICKING, 2)],
      revision: 2,
      updatedAt: null,
    });

    await removeOneForkliftDriver();

    expect(text(panel())).toContain('Ces besoins ont changé entre-temps.');
    expect(modifications()).toEqual(['Cariste, sam. 12 matin : 3 → 4']);
    await click(button(panel(), 'Remettre ma valeur'));
    expect(modifications()).toEqual(['Cariste, sam. 12 matin : 3 → 2']);
    expect(text(panel())).not.toContain('ont changé entre-temps');
  });

  it('BDD « Enregistrement impossible » : non comptée, puis réessayée', async () => {
    await openPanel();
    api.defineCoverage.mockRejectedValueOnce(new TypeError('Failed to fetch'));

    await removeOneForkliftDriver();

    expect(modifications()).toEqual([]);
    expect(text(panel())).toContain('La modification n’est pas enregistrée.');
    await click(button(panel(), 'Réessayer'));
    expect(modifications()).toEqual(['Cariste, sam. 12 matin : 3 → 2']);
  });

  it('BDD « Semaine sans aucun besoin » : Optimiser est indisponible, avec son motif', async () => {
    api.coverage.mockResolvedValue({
      siteId: SITE,
      weekStartsOn: MONDAY,
      needs: [],
      revision: 2,
      updatedAt: null,
    });
    await openPanel();

    expect(button(panel(), 'Optimiser').disabled).toBe(true);
    expect(text(panel())).toContain('Aucun besoin à couvrir cette semaine');
  });

  it('BDD « Clavier » : le panneau prend le focus, Échap le ferme et le rend au bouton', async () => {
    await openPanel();
    expect(text(document.activeElement)).toBe('Modifier le scénario');
    expect(document.activeElement?.tagName).toBe('H2');

    panel().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await settle();

    expect(page.querySelector('tr-scenario-panel')).toBeNull();
    expect(document.activeElement).toBe(button(page, 'Modifier le scénario'));
  });

  it('génère un premier planning depuis le panneau, sans ouvrir de comparaison', async () => {
    api.week.mockResolvedValue({ latestAttempt: null, latestSchedule: null });
    api.start.mockResolvedValueOnce(generation('A'));
    await openPanel();

    await click(button(panel(), 'Générer le planning'));

    expect(TestBed.inject(Router).url).toBe(ADDRESS);
    expect(text(panel())).toContain('Aucune modification depuis le calcul de 14 h 02');
  });

  it('garde le planning affiché quand les données modifiables ne se lisent pas, et permet de réessayer', async () => {
    api.ruleParameters.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await openPanel();

    expect(page.querySelector('.week-grid')).not.toBeNull();
    expect(text(panel())).toContain('Les données du scénario n’ont pas pu être chargées.');
    await click(button(panel(), 'Réessayer'));
    expect(button(panel(), 'Déclarer l’absence').disabled).toBe(false);
  });

  it('BDD « Déclarer une absence » : listée, comptée, et le planning est à recalculer', async () => {
    await openPanel('Absences');
    expect(text(panel())).toContain('Aucune absence cette semaine.');

    await declareYanisAbsence();

    expect(api.declareAbsence).toHaveBeenCalledWith(
      YANIS,
      { startsAt: '2026-12-06T23:00:00Z', endsAt: '2026-12-07T23:00:00Z', reason: 'LEAVE' },
      expect.any(AbortSignal),
    );
    expect(text(panel().querySelector('.absence-list'))).toContain('Le lun. 7 (journée) · Congé');
    expect(modifications()).toEqual(['Yanis Morel, absence le lun. 7 (journée)']);
    expect(text(page.querySelector('.attempt'))).toContain('À recalculer');
    expect(page.querySelector('.week-grid')).not.toBeNull();
  });

  it('ouvre d’abord l’onglet Absences, le premier des quatre', async () => {
    await openPage();
    await click(button(page, 'Modifier le scénario'));

    const tabs = Array.from(panel().querySelectorAll('.scenario-tabs button'));
    expect(tabs.map(text)).toEqual(['Absences', 'Besoins', 'Créneaux', 'Règles']);
    expect(tabs[0]?.getAttribute('aria-pressed')).toBe('true');
  });

  it('déclare une absence de quelques heures', async () => {
    await openPanel('Absences');
    await click(field(panel(), 'Journées entières'));
    await enter(panel(), 'Jusqu’à', '09:30');

    await declareYanisAbsence();

    expect(modifications()).toEqual(['Yanis Morel, absence le lun. 7, de 06:00 à 09:30']);
  });

  it('refuse une absence qui finit avant de commencer, sans rien envoyer', async () => {
    await openPanel('Absences');
    await enter(panel(), 'Premier jour', '2026-12-09');

    await declareYanisAbsence();
    expect(text(panel().querySelector('[role="alert"]'))).toBe('La fin doit suivre le début.');
    expect(api.declareAbsence).not.toHaveBeenCalled();

    await enter(panel(), 'Dernier jour', '2026-12-10');
    expect(panel().querySelector('[role="alert"]')).toBeNull();
  });

  it('BDD « Rétablir une modification » : une absence déclarée est supprimée', async () => {
    await openPanel('Absences');
    await declareYanisAbsence();

    await click(button(panel(), 'Rétablir : Yanis Morel, absence le lun. 7 (journée)'));

    expect(api.deleteAbsence).toHaveBeenCalledOnce();
    expect(modifications()).toEqual([]);
    expect(text(panel())).toContain('Aucune absence cette semaine.');
  });

  it('BDD « Clavier » : après une suppression, le focus passe au décompte', async () => {
    await openPanel('Absences');
    await declareYanisAbsence();

    await click(button(panel(), 'Supprimer l’absence de Yanis Morel, le lun. 7 (journée)'));

    expect(modifications()).toEqual([]);
    expect(document.activeElement?.className).toBe('scenario-count');
  });

  it('BDD « Enregistrement impossible » : l’absence n’est pas comptée, puis réessayée', async () => {
    await openPanel('Absences');
    api.declareAbsence.mockRejectedValueOnce(new TypeError('Failed to fetch'));

    await declareYanisAbsence();

    expect(modifications()).toEqual([]);
    expect(text(panel())).toContain('L’absence n’est pas enregistrée.');
    await click(button(panel(), 'Réessayer'));
    expect(modifications()).toEqual(['Yanis Morel, absence le lun. 7 (journée)']);
  });

  it('BDD « Changer les horaires d’un créneau » : 13:20 → 14:20', async () => {
    await openPanel('Créneaux');
    expect(text(morningSlot())).toContain('7 h effectives');

    await endMorningAt('14:20');

    expect(modifications()).toEqual(['Matin : 06:00–13:20 → 06:00–14:20']);
    expect(text(morningSlot())).toContain('8 h effectives');
    expect(text(morningSlot())).toContain('avant : 06:00–13:20, pause de 20 min à 10:00');
    expect(text(page.querySelector('.attempt'))).toContain('À recalculer');
  });

  it('BDD « Horaires incohérents » : la pause hors du créneau n’est pas enregistrée', async () => {
    await openPanel('Créneaux');

    await enter(morningSlot(), 'Début de la pause', '05:00');
    await click(button(morningSlot(), 'Enregistrer les horaires'));

    expect(text(morningSlot().querySelector('[role="alert"]'))).toBe(
      'La pause doit tomber pendant le créneau.',
    );
    expect(api.redefineShiftTemplate).not.toHaveBeenCalled();
    expect(modifications()).toEqual([]);
  });

  it('BDD « Rétablir une modification » : les champs reprennent les horaires du planning affiché', async () => {
    await openPanel('Créneaux');
    await endMorningAt('14:20');

    await click(button(panel(), 'Rétablir : Matin : 06:00–13:20 → 06:00–14:20'));

    expect(modifications()).toEqual([]);
    expect(field(morningSlot(), 'Fin').value).toBe('13:20');
  });

  it('BDD « Modification faite ailleurs » : des horaires changés entre-temps ne sont pas écrasés', async () => {
    await openPanel('Créneaux');
    const [current] = await api.shiftTemplates(SITE, new AbortController().signal);
    assert.isDefined(current);
    api.redefineShiftTemplate.mockRejectedValueOnce(new PlanningHttpError(409));
    api.shiftTemplates.mockResolvedValue([{ ...current, endTime: '13:50', revision: 2 }]);

    await endMorningAt('14:20');

    expect(text(panel())).toContain('Ces horaires ont changé entre-temps.');
    expect(field(morningSlot(), 'Fin').value).toBe('13:50');
    await click(button(panel(), 'Remettre mes horaires'));
    expect(modifications()).toEqual(['Matin : 06:00–13:20 → 06:00–14:20']);
    expect(api.redefineShiftTemplate.mock.calls[1]?.[2].expectedRevision).toBe(2);
  });

  it('BDD « Optimiser » : absences et horaires sont bloqués pendant le calcul', async () => {
    api.start.mockReturnValueOnce(new Promise(() => undefined));
    await openPanel('Absences');
    await declareYanisAbsence();
    await click(button(panel(), 'Optimiser'));

    await click(button(panel(), 'Déclarer l’absence'));
    await click(button(panel(), 'Créneaux'));
    await endMorningAt('14:20');

    expect(api.declareAbsence).toHaveBeenCalledOnce();
    expect(api.redefineShiftTemplate).not.toHaveBeenCalled();
  });

  it('garde les heures affichées quand « Journées entières » est coché puis décoché', async () => {
    await openPanel('Absences');
    await click(field(panel(), 'Journées entières'));
    await enter(panel(), 'À partir de', '08:00');
    await enter(panel(), 'Jusqu’à', '09:30');

    await click(field(panel(), 'Journées entières'));
    await click(field(panel(), 'Journées entières'));

    expect(field(panel(), 'À partir de').value).toBe('08:00');
    expect(field(panel(), 'Jusqu’à').value).toBe('09:30');
    await declareYanisAbsence();
    expect(modifications()).toEqual(['Yanis Morel, absence le lun. 7, de 08:00 à 09:30']);
  });

  it('prévient que le motif sera « Autre » avant de rétablir une absence supprimée avant le rechargement', async () => {
    const planning = generation('A');
    const [, yanis] = planning.problem.employees;
    assert.isDefined(yanis);
    yanis.unavailabilities = [
      { startsAt: '2026-12-07T00:00:00+01:00', endsAt: '2026-12-08T00:00:00+01:00' },
    ];
    api.week.mockResolvedValue({ latestAttempt: planning, latestSchedule: planning });
    await openPanel('Absences');

    const restore = button(
      panel(),
      'Rétablir : Yanis Morel, absence supprimée le lun. 7 (journée)',
    );
    const note = document.getElementById(restore.getAttribute('aria-describedby') ?? '');
    expect(text(note)).toContain('elle sera rétablie avec le motif « Autre »');
    await click(restore);
    expect(api.declareAbsence.mock.calls[0]?.[1].reason).toBe('OTHER');
  });

  it('permet d’optimiser quand un salarié écarté redevient éligible, même s’il garde une absence', async () => {
    const createdAt = '2026-12-10T12:00:00.000Z';
    const mondayMorning = { startsAt: '2026-12-07T05:00:00Z', endsAt: '2026-12-07T09:00:00Z' };
    const saturday = { startsAt: '2026-12-11T23:00:00Z', endsAt: '2026-12-12T23:00:00Z' };
    const own = { employeeId: CAMILLE, reason: 'LEAVE', createdAt } as const;
    const partial: AbsenceV1 = { id: 'partial', ...own, ...mondayMorning };
    const wholeDay: AbsenceV1 = { id: 'whole-day', ...own, ...saturday };
    const valuation = { employeeId: CAMILLE, reference: null, daysToDefine: [] };
    const planning = generation('A');
    planning.problem.employees = planning.problem.employees.filter(({ id }) => id !== CAMILLE);
    planning.excludedEmployees = [{ employeeId: CAMILLE, reason: 'ABSENCE_VALUATION_TO_DEFINE' }];
    api.week.mockResolvedValue({ latestAttempt: planning, latestSchedule: planning });
    api.absences.mockResolvedValueOnce([partial, wholeDay]).mockResolvedValue([wholeDay]);
    api.absenceValuations
      .mockResolvedValueOnce([{ ...valuation, status: 'TO_DEFINE', absenceMinutes: null }])
      .mockResolvedValue([{ ...valuation, status: 'VALUED', absenceMinutes: 420 }]);
    await openPanel('Absences');
    expect(button(panel(), 'Optimiser').disabled).toBe(true);

    await click(
      button(panel(), 'Supprimer l’absence de Camille Laurent, le lun. 7, de 06:00 à 10:00'),
    );

    expect(modifications()).toEqual(['Camille Laurent, de nouveau dans le calcul']);
    expect(button(panel(), 'Optimiser').disabled).toBe(false);
  });
});
