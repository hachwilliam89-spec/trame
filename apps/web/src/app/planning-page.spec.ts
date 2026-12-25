import { TestBed } from '@angular/core/testing';
import { ApplicationRef, signal } from '@angular/core';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { type WebIdentity, WebSession } from '@trame/web/auth/data-access';
import type { ScheduleGenerationV1 } from '@trame/shared/contracts/scheduling';
import {
  PlanningState,
  ScenarioState,
  type PlanningCatalog,
} from '@trame/web/scheduling/data-access';
import type { Type } from '@angular/core';

const SITE = '0190f0a0-0000-7000-8000-0000000000d1';
const MORNING = '0190f0a0-0000-7000-8000-000000000011';
const AFTERNOON = '0190f0a0-0000-7000-8000-000000000012';
const FORKLIFT = '0190f0a0-0000-7000-8000-000000000021';
const PICKING = '0190f0a0-0000-7000-8000-000000000022';
const RECEIVING = '0190f0a0-0000-7000-8000-000000000023';
const CAMILLE = '0190f0a0-0000-7000-8000-000000000041';
const NADIA = '0190f0a0-0000-7000-8000-000000000043';
const CREATED_AT = '2026-11-17T08:00:00.000Z';

function shift(date: string, template: string, position: string, requiredCount: number) {
  const morning = template === MORNING;
  return {
    id: `${date}/${template}/${position}`,
    date,
    shiftTemplateId: template,
    positionId: position,
    startsAt: `${date}T${morning ? '06:00' : '13:30'}:00+01:00`,
    endsAt: `${date}T${morning ? '13:20' : '20:50'}:00+01:00`,
    effectiveMinutes: 420,
    requiredSkillIds: [],
    requiredCount,
  };
}

const shifts = [
  shift('2026-11-23', MORNING, RECEIVING, 1),
  shift('2026-11-24', AFTERNOON, PICKING, 1),
  shift('2026-11-28', MORNING, FORKLIFT, 3),
];

function generation(
  id: string,
  result: 'OPTIMAL' | 'INFEASIBLE',
  problemShifts = shifts,
): ScheduleGenerationV1 {
  const schedule = {
    assignments: [
      { shiftId: problemShifts[0]?.id, employeeId: NADIA },
      { shiftId: problemShifts[1]?.id, employeeId: NADIA },
      { shiftId: problemShifts[2]?.id, employeeId: CAMILLE },
    ],
    shortfalls: [{ shiftId: problemShifts[2]?.id, requiredCount: 3, assignedCount: 1 }],
  };
  return {
    id,
    siteId: SITE,
    weekStartsOn: '2026-11-23',
    status: 'SUCCEEDED',
    problem: {
      weekStartsOn: '2026-11-23',
      timeZone: 'Europe/Paris',
      shifts: problemShifts,
      employees: [
        {
          id: CAMILLE,
          qualifications: [],
          contract: { weeklyMinutesMin: 1680, weeklyMinutesMax: 2100, absenceMinutes: 0 },
          unavailabilities: [],
        },
        {
          id: NADIA,
          qualifications: [],
          contract: { weeklyMinutesMin: 840, weeklyMinutesMax: 1260, absenceMinutes: 0 },
          unavailabilities: [],
        },
      ],
      rules: [{ id: 'REPOS_QUOTIDIEN_MIN', minimumMinutes: 660 }],
      objective: { mode: 'STANDARD' },
    },
    excludedEmployees: [],
    absenceValuations: [],
    createdAt: '2026-11-24T19:04:40.000Z',
    finishedAt: '2026-11-24T19:05:22.665Z',
    outcome: {
      result:
        result === 'OPTIMAL' ? { status: result, schedule } : { status: result, schedule: null },
      checkedRules: ['REPOS_QUOTIDIEN_MIN'],
      solveSeconds: 0.2,
    },
  } as unknown as ScheduleGenerationV1;
}

/**
 * La génération telle qu'elle a été calculée : Camille absente tout le lundi (7 h valorisées),
 * Nadia indisponible le mardi matin. Ces absences ont pu être supprimées depuis : l'écran ne lit
 * que l'instantané.
 */
function withAbsences(shown: ScheduleGenerationV1): ScheduleGenerationV1 {
  const [camille, nadia] = shown.problem.employees;
  if (camille === undefined || nadia === undefined) throw new Error('Deux salariés attendus.');
  const employees = [
    {
      ...camille,
      contract: { ...camille.contract, absenceMinutes: 420 },
      unavailabilities: [
        { startsAt: '2026-11-23T00:00:00+01:00', endsAt: '2026-11-24T00:00:00+01:00' },
      ],
    },
    {
      ...nadia,
      unavailabilities: [
        { startsAt: '2026-11-24T06:00:00+01:00', endsAt: '2026-11-24T10:00:00+01:00' },
      ],
    },
  ];
  return { ...shown, problem: { ...shown.problem, employees } };
}

const catalog = {
  site: {
    id: SITE,
    code: 'DEMO',
    name: 'Entrepôt de démonstration',
    timeZone: 'Europe/Paris',
    createdAt: CREATED_AT,
  },
  positions: [
    { id: FORKLIFT, name: 'Cariste' },
    { id: PICKING, name: 'Préparateur de commandes' },
    { id: RECEIVING, name: 'Réceptionnaire' },
  ],
  skills: [],
  shiftTemplates: [
    { id: MORNING, label: 'Matin' },
    { id: AFTERNOON, label: 'Après-midi' },
  ],
  employees: [
    { id: CAMILLE, firstName: 'Camille', lastName: 'Laurent' },
    { id: NADIA, firstName: 'Nadia', lastName: 'Guérin' },
  ],
} as unknown as PlanningCatalog;

describe('Page Planning', () => {
  let planning: {
    phase: ReturnType<typeof signal<string>>;
    catalog: ReturnType<typeof signal<PlanningCatalog | undefined>>;
    latestAttempt: ReturnType<typeof signal<ScheduleGenerationV1 | null>>;
    readGeneration: ReturnType<typeof vi.fn>;
    latestSchedule: ReturnType<typeof signal<ScheduleGenerationV1 | null>>;
    request: ReturnType<typeof signal<string>>;
    isCalculating: ReturnType<typeof signal<boolean>>;
    limit: ReturnType<typeof signal<undefined>>;
    open: ReturnType<typeof vi.fn>;
    generate: ReturnType<typeof vi.fn>;
    resume: ReturnType<typeof vi.fn>;
  };
  let query: BehaviorSubject<ReturnType<typeof convertToParamMap>>;
  let PlanningPage: Type<unknown>;
  let identity: ReturnType<typeof signal<WebIdentity | undefined>>;

  beforeEach(async () => {
    // La page est chargée à la demande, comme par la route `planning`.
    ({ PlanningPage } = await import('@trame/web/scheduling/feature-planning'));
    identity = signal<WebIdentity | undefined>({
      subject: 'manager-A',
      organizationId: 'org-A',
      roles: ['manager'],
    });
    const shown = generation('A', 'OPTIMAL');
    planning = {
      phase: signal('ready'),
      catalog: signal<PlanningCatalog | undefined>(catalog),
      latestAttempt: signal<ScheduleGenerationV1 | null>(shown),
      readGeneration: vi.fn(async () => shown),
      latestSchedule: signal<ScheduleGenerationV1 | null>(shown),
      request: signal('idle'),
      isCalculating: signal(false),
      limit: signal(undefined),
      open: vi.fn(async () => undefined),
      generate: vi.fn(async () => undefined),
      resume: vi.fn(async () => undefined),
    };
    query = new BehaviorSubject(convertToParamMap({ site: SITE, semaine: '2026-11-23' }));
    await TestBed.configureTestingModule({
      imports: [PlanningPage],
      providers: [
        provideRouter([]),
        { provide: WebSession, useValue: { identity } },
        { provide: PlanningState, useValue: planning },
        {
          // Les données modifiables ont leurs propres tests (`scenario-panel.spec.ts`).
          provide: ScenarioState,
          useValue: {
            phase: signal('loading'),
            needs: signal(undefined),
            rules: signal(undefined),
            absences: signal(undefined),
            slots: signal(undefined),
            saving: signal(false),
            open: vi.fn(async () => undefined),
          },
        },
        { provide: ActivatedRoute, useValue: { queryParamMap: query } },
      ],
    }).compileComponents();
  });

  async function render(): Promise<HTMLElement> {
    const fixture = TestBed.createComponent(PlanningPage);
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  function text(element: Element | null | undefined): string {
    return (element?.textContent ?? '').replace(/\s+/g, ' ').trim();
  }

  function rowOf(page: HTMLElement, name: string): HTMLTableRowElement | undefined {
    return employeeRows(page).find((row) => text(row.querySelector('th')).startsWith(name));
  }

  function employeeRows(page: HTMLElement): HTMLTableRowElement[] {
    return Array.from(page.querySelectorAll<HTMLTableRowElement>('.week-grid tr.employee-row'));
  }

  function buttonNamed(page: HTMLElement, selector: string, name: string): HTMLButtonElement {
    const button = Array.from(page.querySelectorAll<HTMLButtonElement>(selector)).find(
      (candidate) => text(candidate) === name,
    );
    assert.isDefined(button, `Bouton « ${name} » introuvable dans ${selector}`);
    return button;
  }

  it('BDD : Avant et Après changent la grille, les heures et le calcul sans relancer le moteur', async () => {
    const after = generation('B', 'OPTIMAL');
    const result = after.outcome?.result;
    if (result?.status !== 'OPTIMAL') throw new Error('Planning attendu');
    result.schedule.assignments.shift();
    planning.latestSchedule.set({
      ...after,
      referenceGenerationId: 'A',
      finishedAt: '2026-11-24T19:09:00.000Z',
    });
    const page = await render();
    const beforeButton = buttonNamed(page, 'button', 'Avant');
    const afterButton = buttonNamed(page, 'button', 'Après');
    expect(afterButton.getAttribute('aria-pressed')).toBe('true');
    expect(text(page.querySelector('.week-facts'))).toContain('14 h');
    expect(text(rowOf(page, 'Nadia'))).toContain('Retirée');
    expect(text(page)).toContain('Calcul de 20 h 09');
    expect(text(page.querySelector('.week-facts'))).toContain('−7 h');
    buttonNamed(page, '.employee-link', 'Nadia Guérin').click();
    await TestBed.inject(ApplicationRef).whenStable();
    buttonNamed(page, '.view-switch button', 'Jour').click();
    beforeButton.click();
    await TestBed.inject(ApplicationRef).whenStable();
    expect(buttonNamed(page, '.employee-link', 'Nadia Guérin').getAttribute('aria-expanded')).toBe(
      'false',
    );
    expect(beforeButton.getAttribute('aria-pressed')).toBe('true');
    expect(text(page.querySelector('.week-facts'))).toContain('21 h');
    expect(text(rowOf(page, 'Nadia'))).toContain('Retirée à 20 h 09');
    expect(text(page)).toContain('Calcul de 20 h 05');
    expect(text(page.querySelector('.day-switch'))).toContain('1 modif.');
    afterButton.click();
    await TestBed.inject(ApplicationRef).whenStable();
    expect(text(page.querySelector('.week-facts'))).toContain('14 h');
    expect(planning.readGeneration).toHaveBeenCalledTimes(1);
    expect(planning.generate).not.toHaveBeenCalled();
  });

  it('conserve le planning sans bascule si la référence est inaccessible ou hors semaine', async () => {
    planning.latestSchedule.set({ ...generation('B', 'OPTIMAL'), referenceGenerationId: 'A' });
    planning.readGeneration.mockRejectedValueOnce(new Error('404'));
    const page = await render();
    expect(page.querySelector('.week-grid')).not.toBeNull();
    expect(text(page)).toContain('Planning d’avant indisponible');
    planning.readGeneration.mockResolvedValueOnce({
      ...generation('A', 'OPTIMAL'),
      weekStartsOn: '2026-11-30',
    });
    planning.latestSchedule.set({ ...generation('C', 'OPTIMAL'), referenceGenerationId: 'A' });
    await TestBed.inject(ApplicationRef).whenStable();
    expect(page.querySelector('.version-switch')).toBeNull();
    expect(text(page)).toContain('Planning d’avant indisponible');
  });

  it('BDD : le lien de comparaison vise le planning affiché et sa référence', async () => {
    planning.latestSchedule.set({ ...generation('B', 'OPTIMAL'), referenceGenerationId: 'A' });
    planning.latestAttempt.set(generation('C', 'INFEASIBLE'));

    const page = await render();
    const link = Array.from(page.querySelectorAll('a')).find(
      (candidate) => candidate.textContent?.trim() === 'Voir ce qui a changé',
    );

    expect(link?.getAttribute('href')).toBe('/planning/comparaison?avant=A&apres=B');
    planning.latestSchedule.set(generation('D', 'OPTIMAL'));
    await TestBed.inject(ApplicationRef).whenStable();
    expect(page.textContent).not.toContain('Voir ce qui a changé');
  });

  it('ouvre la semaine de l’adresse et titre la page avec le site, le numéro et les dates', async () => {
    const page = await render();

    expect(planning.open).toHaveBeenCalledWith(SITE, '2026-11-23');
    expect(text(page.querySelector('h1'))).toBe('23–29 novembre 2026');
    expect(text(page.querySelector('.week-label'))).toBe(
      'Entrepôt de démonstration · Planning de la semaine 48',
    );
    expect(text(page.querySelector('.week-status'))).toContain(
      'Aucun besoin planifié : mercredi, jeudi, vendredi, dimanche',
    );
  });

  it('Grille de la semaine : une ligne par salarié, ses créneaux, le poste tenu et ses heures face au contrat', async () => {
    const page = await render();

    const nadia = rowOf(page, 'Nadia Guérin');
    const nadiaShifts = Array.from(nadia?.querySelectorAll('button.shift') ?? []).map(text);
    expect(nadiaShifts).toEqual(['06–13:20 RÉC', '13:30–20:50']);
    expect(nadia?.querySelector('button.shift')?.getAttribute('aria-label')).toBe(
      '06–13:20 RÉC, Nadia Guérin, Lundi 23, Matin, Réceptionnaire',
    );
    expect(text(nadia?.querySelector('.weekly-hours strong'))).toBe('14 h');
    expect(text(nadia?.querySelector('.weekly-hours .meta'))).toBe('Contrat 14–21 h');
    const camille = rowOf(page, 'Camille Laurent');
    expect(Array.from(camille?.querySelectorAll('button.shift') ?? []).map(text)).toEqual([
      '06–13:20',
    ]);
    expect(text(page.querySelector('.legend'))).toBe(
      'Matin 06 h–13 h 20 Après-midi 13 h 30–20 h 50',
    );
  });

  it('affiche et distingue deux affectations du même salarié sur une journée', async () => {
    const monday = '2026-11-23';
    const morning = {
      ...shift(monday, MORNING, RECEIVING, 1),
      endsAt: `${monday}T08:00:00+01:00`,
      effectiveMinutes: 100,
    };
    const evening = {
      ...shift(monday, AFTERNOON, PICKING, 1),
      startsAt: `${monday}T19:00:00+01:00`,
      endsAt: `${monday}T21:00:00+01:00`,
      effectiveMinutes: 100,
    };
    const saturday = shift('2026-11-28', MORNING, FORKLIFT, 3);
    planning.latestSchedule.set(generation('A', 'OPTIMAL', [morning, evening, saturday]));

    const fixture = TestBed.createComponent(PlanningPage);
    await fixture.whenStable();
    const page = fixture.nativeElement as HTMLElement;
    const row = rowOf(page, 'Nadia Guérin');
    assert.isDefined(row);
    const mondayCell = row.cells.item(1);
    assert.isNotNull(mondayCell);
    const buttons = Array.from(mondayCell.querySelectorAll<HTMLButtonElement>('button.shift'));
    expect(buttons.map(text)).toEqual(['06–08 RÉC', '19–21']);
    expect(text(row.querySelector('.weekly-hours strong'))).toBe('3 h 20');

    buttons[1]?.click();
    await fixture.whenStable();
    expect(buttons.map((button) => button.getAttribute('aria-pressed'))).toEqual(['false', 'true']);
    expect(text(page.querySelector('.assignment-detail'))).toContain('19 h–21 h');

    // Un second appui referme le détail, qui recouvre le bas de l'écran sur téléphone.
    buttons[1]?.click();
    await fixture.whenStable();
    expect(buttons[1]?.getAttribute('aria-pressed')).toBe('false');
    expect(text(page.querySelector('.assignment-detail'))).toBe('');

    buttonNamed(page, '.view-switch button', 'Jour').click();
    await fixture.whenStable();
    buttonNamed(page, '.day-switch button', 'Lun. 23').click();
    await fixture.whenStable();
    expect(rowOf(page, 'Nadia Guérin')?.querySelectorAll('button.shift')).toHaveLength(2);

    row.querySelector<HTMLButtonElement>('.employee-link')?.click();
    await fixture.whenStable();
    const employeeDay = page.querySelector('.employee-week tbody tr');
    const assignments = Array.from(employeeDay?.querySelectorAll('.employee-assignment') ?? []);
    expect(assignments.map((entry) => Array.from(entry.children).map(text))).toEqual([
      ['Matin · Réceptionnaire', '06 h–08 h'],
      ['Après-midi · Préparateur de commandes', '19 h–21 h'],
    ]);
  });

  it('Couverture par créneau : le manque du samedi matin est mis en évidence en tête du jour', async () => {
    const page = await render();

    const saturday = Array.from(page.querySelectorAll('.week-grid thead th')).find((header) =>
      text(header).includes('Sam. 28'),
    );
    const slot = saturday?.querySelector('.day-slots li');
    expect(text(slot?.querySelector('.slot-count'))).toBe('M 1/3');
    expect(slot?.classList.contains('short')).toBe(true);
    expect(text(slot?.querySelector('.visually-hidden'))).toBe(
      'Matin : 1 place pourvue sur 3, 2 manquantes',
    );
  });

  it('Règles vérifiées : chaque règle avec sa valeur et sa référence légale', async () => {
    const page = await render();

    const rules = Array.from(page.querySelectorAll('#planning-rules li')).map(text);
    expect(rules).toEqual([
      'Repos quotidien d’au moins 11 h consécutives · C. trav., art. L3131-1',
    ]);
  });

  it('garde le planning précédent quand le dernier essai ne trouve aucun planning légal', async () => {
    planning.latestAttempt.set(generation('B', 'INFEASIBLE'));

    const page = await render();

    expect(text(page.querySelector('[role="status"]'))).toContain(
      'aucun planning ne respecte les règles pour cette semaine. Le planning affiché reste celui du calcul précédent.',
    );
    expect(employeeRows(page)).toHaveLength(2);
  });

  it('Aucun planning légal : sans calcul précédent, l’écran ne propose aucune grille', async () => {
    planning.latestAttempt.set(generation('B', 'INFEASIBLE'));
    planning.latestSchedule.set(null);

    const page = await render();

    expect(text(page.querySelector('[role="status"]'))).toContain(
      'aucun planning ne respecte les règles',
    );
    expect(page.querySelector('.week-grid')).toBeNull();
    expect(page.querySelector('.coverage')).toBeNull();
  });

  it('génère le planning d’une semaine sans calcul, puis reprend un suivi coupé', async () => {
    planning.latestAttempt.set(null);
    planning.latestSchedule.set(null);
    const fixture = TestBed.createComponent(PlanningPage);
    await fixture.whenStable();
    const page = fixture.nativeElement as HTMLElement;
    const action = () => page.querySelector<HTMLButtonElement>('.attempt button');

    expect(text(action())).toBe('Générer le planning');
    action()?.click();
    expect(planning.generate).toHaveBeenCalledOnce();

    planning.latestAttempt.set({ ...generation('A', 'OPTIMAL'), status: 'RUNNING' });
    planning.request.set('interrupted');
    await fixture.whenStable();
    expect(text(action())).toBe('Reprendre le suivi');
    action()?.click();
    expect(planning.resume).toHaveBeenCalledOnce();
    expect(planning.generate).toHaveBeenCalledOnce();
  });

  it('explique au visiteur l’attente de son premier planning, puis montre le résultat (US-021)', async () => {
    identity.set({ subject: 'demo-visitor', organizationId: SITE, roles: ['demo-visitor'] });
    planning.latestAttempt.set({ ...generation('A', 'OPTIMAL'), status: 'RUNNING' });
    planning.latestSchedule.set(null);
    planning.request.set('following');
    planning.isCalculating.set(true);
    const fixture = TestBed.createComponent(PlanningPage);
    await fixture.whenStable();
    const page = fixture.nativeElement as HTMLElement;

    const waiting = page.querySelector('tr-first-calculation');
    expect(waiting?.getAttribute('role')).toBe('status');
    expect(text(waiting)).toContain('Trame calcule votre premier planning');
    expect(text(waiting)).toContain(`${catalog.employees.length} salariés`);
    expect(text(waiting?.querySelector('[aria-current="step"]'))).toBe('Calcul du planning');

    planning.latestAttempt.set(generation('A', 'OPTIMAL'));
    planning.latestSchedule.set(generation('A', 'OPTIMAL'));
    planning.request.set('idle');
    planning.isCalculating.set(false);
    await fixture.whenStable();
    expect(page.querySelector('tr-first-calculation')).toBeNull();
    expect(page.querySelector('.week-grid')).not.toBeNull();
  });

  it('rend « Reprendre le suivi » au visiteur dont le premier calcul n’est plus suivi (US-021)', async () => {
    identity.set({ subject: 'demo-visitor', organizationId: SITE, roles: ['demo-visitor'] });
    planning.latestAttempt.set({ ...generation('A', 'OPTIMAL'), status: 'RUNNING' });
    planning.latestSchedule.set(null);
    planning.request.set('interrupted');
    planning.isCalculating.set(true);

    const page = await render();

    expect(page.querySelector('tr-first-calculation')).toBeNull();
    expect(text(page.querySelector('.attempt button'))).toBe('Reprendre le suivi');
  });

  it('refuse une adresse sans site ni semaine valides, sans rien charger', async () => {
    query.next(convertToParamMap({ site: SITE, semaine: '2026-11-24' }));

    const page = await render();

    expect(text(page.querySelector('h1'))).toBe('Adresse du planning incomplète');
    expect(planning.open).not.toHaveBeenCalled();
  });

  it('passe en vue Jour sur le samedi, puis ouvre la semaine d’un salarié et la referme au clavier', async () => {
    const fixture = TestBed.createComponent(PlanningPage);
    await fixture.whenStable();
    const page = fixture.nativeElement as HTMLElement;

    buttonNamed(page, '.view-switch button', 'Jour').click();
    await fixture.whenStable();
    buttonNamed(page, '.day-switch button', 'Sam. 28').click();
    await fixture.whenStable();
    const columns = Array.from(page.querySelectorAll('.week-grid thead th'));
    expect(columns).toHaveLength(3);
    expect(text(columns[1])).toContain('Sam. 28');

    const trigger = page.querySelector<HTMLButtonElement>('.employee-link');
    trigger?.click();
    await fixture.whenStable();
    const profile = page.querySelector('.employee-profile');
    expect(text(profile?.querySelector('h3'))).toBe('Camille Laurent');
    const days = Array.from(profile?.querySelectorAll('tbody tr') ?? []).map((row) => [
      text(row.querySelector('th')),
      ...Array.from(row.querySelectorAll('td span')).map(text),
    ]);
    expect(days).toContainEqual(['Samedi 28', 'Matin · Cariste', '06 h–13 h 20']);
    expect(days).toContainEqual(['Dimanche 29', 'Aucun besoin planifié']);
    expect(document.activeElement?.textContent?.trim()).toBe('Fermer');

    profile?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await fixture.whenStable();
    expect(page.querySelector('.employee-profile')).toBeNull();
  });

  describe('en-tête, chiffres et absences (US-071, tranche 1)', () => {
    function facts(page: HTMLElement): string[][] {
      return Array.from(page.querySelectorAll('.week-facts > div')).map((fact) => [
        text(fact.querySelector('dt')),
        text(fact.querySelector('dd')),
      ]);
    }

    it('BDD : chiffre la semaine générée et annonce la durée du calcul', async () => {
      const page = await render();

      expect(text(page.querySelector('.engine-pill'))).toBe('Proposé par le moteur · 0,2 s');
      expect(facts(page)).toEqual([
        ['Places pourvues', '3 / 5'],
        ['Couverture', expect.stringMatching(/^60\s?%$/)],
        ['Manques', '2 · sam. matin'],
        ['Heures planifiées', '21 h'],
        ['Contraintes du moteur respectées', '1 règle'],
      ]);
    });

    it('BDD : lit les absences dans l’instantané, et les garde tant que la génération est la même', async () => {
      const shown = withAbsences(generation('A', 'OPTIMAL'));
      planning.latestSchedule.set(shown);
      planning.latestAttempt.set(shown);

      const page = await render();

      const camille = rowOf(page, 'Camille Laurent');
      const camilleMonday = camille?.querySelectorAll('td')[0];
      expect(text(camilleMonday)).toBe('Absence');
      expect(text(camille?.querySelector('.weekly-hours'))).toBe(
        '7 h planifiées · 7 h d’absence · minimum restant 21 h Contrat 28–35 h',
      );
      const nadiaTuesday = rowOf(page, 'Nadia Guérin')?.querySelectorAll('td')[1];
      expect(text(nadiaTuesday?.querySelector('.absence'))).toBe('Absence 06 h–10 h');
      expect(nadiaTuesday?.querySelector('button.shift')?.getAttribute('aria-label')).toContain(
        'Après-midi',
      );

      planning.latestAttempt.set(generation('B', 'INFEASIBLE'));
      await TestBed.inject(ApplicationRef).whenStable();
      expect(text(rowOf(page, 'Camille Laurent')?.querySelectorAll('td')[0])).toBe('Absence');
    });

    it('BDD : sans planning exploitable, aucun chiffre ni « Contraintes du moteur respectées »', async () => {
      planning.latestAttempt.set(generation('B', 'INFEASIBLE'));
      planning.latestSchedule.set(null);

      const page = await render();

      expect(page.querySelector('.week-facts')).toBeNull();
      expect(page.querySelector('.engine-pill')).toBeNull();
      expect(text(page.querySelector('[role="status"]'))).toContain(
        'Calcul du mardi 24 novembre à 20 h 05 : aucun planning ne respecte les règles',
      );
    });

    it('BDD : après un échec, la pastille et les chiffres restent ceux du planning affiché, et l’échec est daté', async () => {
      const failed = generation('B', 'INFEASIBLE');
      planning.latestAttempt.set({
        ...failed,
        outcome: failed.outcome === undefined ? undefined : { ...failed.outcome, solveSeconds: 30 },
      });

      const page = await render();

      expect(text(page.querySelector('.engine-pill'))).toBe('Proposé par le moteur · 0,2 s');
      expect(facts(page)[0]).toEqual(['Places pourvues', '3 / 5']);
      expect(text(page.querySelector('[role="status"]'))).toContain(
        'Calcul du mardi 24 novembre à 20 h 05 : aucun planning ne respecte les règles pour cette semaine. Le planning affiché reste celui du calcul précédent.',
      );
    });

    it('BDD : passe à la semaine précédente ou suivante par l’adresse', async () => {
      const page = await render();

      const previous = page.querySelector('a[aria-label="Semaine précédente"]');
      const next = page.querySelector('a[aria-label="Semaine suivante"]');
      expect(previous?.getAttribute('href')).toBe(`/planning?site=${SITE}&semaine=2026-11-16`);
      expect(next?.getAttribute('href')).toBe(`/planning?site=${SITE}&semaine=2026-11-30`);
    });

    it('BDD isolation : le site d’une autre organisation est introuvable', async () => {
      planning.phase.set('missing');

      const page = await render();

      expect(text(page.querySelector('h1'))).toBe('Site introuvable');
      expect(page.querySelector('.week-facts')).toBeNull();
    });
  });

  describe('grille : couverture par jour, groupes, habilitations, recherche et vues (US-071, tranche 2)', () => {
    const CACES_3 = '0190f0a0-0000-7000-8000-0000000000c3';

    function withQualification(shown: ScheduleGenerationV1): ScheduleGenerationV1 {
      const employees = shown.problem.employees.map((employee) =>
        employee.id === CAMILLE
          ? { ...employee, qualifications: [{ skillId: CACES_3, expiresOn: '2026-11-25' }] }
          : employee,
      );
      return { ...shown, problem: { ...shown.problem, employees } };
    }

    it('BDD : affiche « Sans besoin » en tête d’un jour sans besoin', async () => {
      const page = await render();

      const sunday = Array.from(page.querySelectorAll('.week-grid thead th')).find((header) =>
        text(header).includes('Dim. 29'),
      );
      expect(text(sunday)).toContain('Sans besoin');
      expect(sunday?.querySelector('.day-slots')).toBeNull();
    });

    it('BDD : groupe les salariés sous le poste qu’ils occupent le plus', async () => {
      const page = await render();

      const groups = Array.from(page.querySelectorAll('.week-grid tr.group-row th')).map(text);
      expect(groups).toEqual(['Cariste 1', 'Préparateur de commandes 1']);
    });

    it('BDD : montre le nom complet et l’échéance de l’habilitation, aussi dans la fiche ouverte au clavier', async () => {
      const shown = withQualification(generation('A', 'OPTIMAL'));
      planning.latestSchedule.set(shown);
      planning.latestAttempt.set(shown);
      planning.catalog.set({
        ...catalog,
        skills: [{ id: CACES_3, name: 'CACES R489 catégorie 3', createdAt: CREATED_AT }],
      });
      const fixture = TestBed.createComponent(PlanningPage);
      await fixture.whenStable();
      const page = fixture.nativeElement as HTMLElement;

      const camille = rowOf(page, 'Camille Laurent');
      const expected = 'CACES R489 catégorie 3 jusqu’au mer. 25 inclus';
      expect(text(camille?.querySelector('.qualifications'))).toBe(expected);
      expect(camille?.querySelector('.qualifications')?.getAttribute('title')).toBe(expected);
      camille?.querySelector<HTMLButtonElement>('.employee-link')?.click();
      await fixture.whenStable();
      const inProfile = page.querySelectorAll('.employee-profile .employee-qualifications li');
      expect(Array.from(inProfile).map(text)).toEqual([expected]);
    });

    it('BDD : place la bande d’heures sur l’échelle commune et le repère aux heures planifiées', async () => {
      const page = await render();

      const camille = rowOf(page, 'Camille Laurent');
      const band = camille?.querySelector<HTMLElement>('.hours-band .band');
      const marker = camille?.querySelector<HTMLElement>('.hours-band .marker');
      expect([band?.style.left, band?.style.width, marker?.style.left]).toEqual([
        '58.33%',
        '14.58%',
        '14.58%',
      ]);
    });

    it('BDD : filtre les lignes de l’équipe par la recherche, sans toucher à la couverture du site', async () => {
      const fixture = TestBed.createComponent(PlanningPage);
      await fixture.whenStable();
      const page = fixture.nativeElement as HTMLElement;
      const search = page.querySelector<HTMLInputElement>('input[type="search"]');
      assert.isNotNull(search);

      search.value = 'nad';
      search.dispatchEvent(new Event('input'));
      await fixture.whenStable();

      expect(employeeRows(page).map((row) => text(row.querySelector('.employee-link')))).toEqual([
        'Nadia Guérin',
      ]);
      expect(text(page.querySelector('.search-status'))).toBe('1 salarié');
      expect(text(page.querySelector('.week-facts dd'))).toBe('3 / 5');

      search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await fixture.whenStable();
      expect(search.value).toBe('');
      expect(employeeRows(page)).toHaveLength(2);
    });

    it('place le focus dans la recherche avec la touche « / »', async () => {
      const page = await render();

      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: '/', bubbles: true }));

      expect(document.activeElement).toBe(page.querySelector('input[type="search"]'));
    });

    it('BDD : retrouve dans la vue Par poste le jour, le créneau et le poste de chaque manque', async () => {
      const fixture = TestBed.createComponent(PlanningPage);
      await fixture.whenStable();
      const page = fixture.nativeElement as HTMLElement;

      buttonNamed(page, '.view-switch button', 'Par poste').click();
      await fixture.whenStable();

      expect(page.querySelector('.week-grid')).toBeNull();
      const understaffed = page.querySelector('.coverage-table tr.understaffed');
      expect(Array.from(understaffed?.querySelectorAll('td') ?? []).map(text)).toEqual([
        'Samedi 28',
        'Matin',
        'Cariste',
        '1 / 3 · 2 manquants',
      ]);
    });
  });
});
