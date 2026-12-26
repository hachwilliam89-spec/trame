import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { DemoVisit, LastSpace, WebSession } from '@trame/web/auth/data-access';
import { provideRouter, Router } from '@angular/router';
import {
  ComparisonState,
  DiagnosticState,
  PlanningState,
  ScenarioState,
} from '@trame/web/scheduling/data-access';
import { App } from './app';
import { appRoutes } from './app.routes';
import { unreadAdjustments } from './unread-adjustments.fixture';

describe('Premier parcours Guidé', () => {
  const identity = { subject: 'manager-A', organizationId: 'organization-A', roles: ['manager'] };
  let session: {
    identity: ReturnType<typeof signal<typeof identity | undefined>>;
    status: ReturnType<typeof signal<string>>;
    login: ReturnType<typeof vi.fn>;
    logout: ReturnType<typeof vi.fn>;
    expire: ReturnType<typeof vi.fn>;
  };
  let diagnostic: {
    phase: ReturnType<typeof signal<string>>;
    run: ReturnType<typeof signal<unknown>>;
    historyExpired: ReturnType<typeof signal<boolean>>;
    identify: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
    start: ReturnType<typeof vi.fn>;
    resume: ReturnType<typeof vi.fn>;
  };
  const demoSite = {
    id: '0190f0a0-0000-7000-8000-0000000000d1',
    code: 'DEMO',
    name: 'Entrepôt de démonstration',
    timeZone: 'Europe/Paris',
    createdAt: '2026-11-17T08:00:00.000Z',
  };
  const listSites = vi.fn();
  const openPlanning = vi.fn();
  let comparison: {
    phase: ReturnType<typeof signal<string>>;
    generations: ReturnType<typeof signal<undefined>>;
    catalog: ReturnType<typeof signal<undefined>>;
    identify: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
    open: ReturnType<typeof vi.fn>;
  };
  let scenarioPhase: ReturnType<typeof signal<string>>;
  beforeEach(async () => {
    scenarioPhase = signal('idle');
    listSites.mockReset().mockResolvedValue([demoSite]);
    openPlanning.mockReset();
    session = {
      identity: signal<typeof identity | undefined>(undefined),
      status: signal('anonymous'),
      login: vi.fn(async () => undefined),
      logout: vi.fn(async () => undefined),
      expire: vi.fn(),
    };
    diagnostic = {
      phase: signal('ready'),
      run: signal(undefined),
      historyExpired: signal(false),
      identify: vi.fn(async () => undefined),
      disconnect: vi.fn(),
      start: vi.fn(async () => undefined),
      resume: vi.fn(async () => undefined),
    };
    comparison = {
      phase: signal('loading'),
      generations: signal(undefined),
      catalog: signal(undefined),
      identify: vi.fn(async () => undefined),
      disconnect: vi.fn(),
      open: vi.fn(async () => undefined),
    };
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [
        provideRouter(appRoutes),
        { provide: WebSession, useValue: session },
        {
          // La démonstration a ses propres tests (`demo/demo-visitor.spec.ts`).
          provide: DemoVisit,
          useValue: {
            isOpen: false,
            session: signal(undefined),
            hasEnded: signal(false),
            busy: signal(undefined),
            failure: signal(undefined),
            waiting: signal(undefined),
          },
        },
        { provide: LastSpace, useValue: { read: vi.fn(), remember: vi.fn() } },
        { provide: DiagnosticState, useValue: diagnostic },
        { provide: ComparisonState, useValue: comparison },
        unreadAdjustments(),
        {
          provide: PlanningState,
          useValue: {
            phase: signal('idle'),
            identify: vi.fn(async () => undefined),
            disconnect: vi.fn(),
            listSites,
            open: openPlanning,
            catalog: signal(undefined),
            latestAttempt: signal(null),
            latestSchedule: signal(null),
            request: signal('idle'),
            isCalculating: signal(false),
          },
        },
        {
          provide: ScenarioState,
          useValue: {
            phase: scenarioPhase,
            needs: signal(undefined),
            rules: signal(undefined),
            identify: vi.fn(async () => undefined),
            disconnect: vi.fn(),
            open: vi.fn(async () => undefined),
          },
        },
      ],
    }).compileComponents();
    // Une adresse sans compte requis : chaque test ouvre ensuite la sienne.
    await TestBed.inject(Router).navigateByUrl('/diagnostic');
  });
  it('affiche le logo et déclenche la connexion par redirection sans formulaire de mot de passe', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    expect(element.querySelector('img')?.alt).toBe('Trame');
    expect(element.querySelector('input[type=password]')).toBeNull();
    (element.querySelector('button') as HTMLButtonElement).click();
    expect(session.login).toHaveBeenCalledOnce();
  });
  it('ferme la session quand elle expire pendant un enregistrement du scénario (US-094)', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();

    scenarioPhase.set('expired');
    await fixture.whenStable();

    expect(session.expire).toHaveBeenCalledOnce();
  });
  it('n’annonce un espace de démonstration que hors d’un compte (US-021)', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    expect(element.querySelector('header')?.textContent).toContain('Espace de démonstration');

    session.identity.set(identity);
    session.status.set('authenticated');
    await fixture.whenStable();

    expect(element.querySelector('header')?.textContent).not.toContain('Espace de démonstration');
    expect(element.querySelector('tr-demo-bar')).toBeNull();
    const buttons = Array.from(element.querySelectorAll('button'), (button) =>
      button.textContent?.trim(),
    );
    expect(buttons).toContain('Se déconnecter');
    expect(buttons).not.toContain('Se connecter');
  });

  it('dit le but de Trame et mène vers l’aperçu du planning et la connexion', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;

    expect(element.querySelector('h1')?.textContent).toContain(
      'Composez la semaine de votre équipe.',
    );
    expect(element.querySelector('a[href="#apercu-planning"]')).not.toBeNull();
    expect(element.querySelector('a[href="#diagnostic-start"]')).not.toBeNull();
    expect(element.querySelector('#diagnostic-start')?.textContent).toContain('Se connecter');
    expect(element.querySelectorAll('button').length).toBe(1);
  });

  it('donne l’état réel de chaque fil sans promettre ce qui n’existe pas', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;

    const threads = Array.from(element.querySelectorAll('.thread-row'));
    const states = threads.map((thread) => thread.querySelector('.status')?.textContent?.trim());
    expect(states).toEqual(['Disponible sur compte', 'Bientôt', 'Bientôt']);
  });

  it('présente l’aperçu du planning comme une maquette aux données fictives', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;

    const caption = element.querySelector('.preview table caption')?.textContent ?? '';
    expect(caption).toContain('Maquette');
    expect(caption).toContain('données fictives');
    expect(element.querySelector('.preview')?.textContent).toContain('06:00–13:20');
    expect(diagnostic.start).not.toHaveBeenCalled();
  });

  it('montre l’avancement du projet et ses sources', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;

    const progress = element.querySelector('#avancement');
    const headings = Array.from(progress?.querySelectorAll('h3') ?? []).map((heading) =>
      heading.textContent?.trim(),
    );
    expect(headings).toEqual(['Déjà en service', 'Planning de démonstration', 'Ensuite']);
    const sources = Array.from(progress?.querySelectorAll<HTMLAnchorElement>('a') ?? []);
    expect(sources.map((link) => link.getAttribute('href'))).toEqual([
      'https://github.com/hachwilliam89-spec/trame',
      'https://github.com/hachwilliam89-spec/trame/tree/main/docs/adr',
    ]);
  });

  it('propose de demander un accès par le portfolio, sans exposer d’adresse e-mail', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;

    const request = Array.from(element.querySelectorAll<HTMLAnchorElement>('a')).find((link) =>
      link.textContent?.includes('Demander un accès de démonstration'),
    );
    expect(request?.getAttribute('href')).toBe('https://www.wkhach.dev/#contact');
    expect(request?.getAttribute('rel')).toBe('noopener noreferrer');
    expect(element.innerHTML).not.toMatch(/mailto:|@[a-z0-9-]+\.[a-z]{2,}/i);
  });

  it('propose le test au manager et déclenche le vrai état sans animation simulée', async () => {
    session.identity.set(identity);
    session.status.set('authenticated');
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    expect(element.querySelector('h1')?.textContent).toBe('Tester le moteur');
    const launch = Array.from(element.querySelectorAll('button')).find((button) =>
      button.textContent?.includes('Tester le moteur'),
    );
    launch?.click();
    expect(diagnostic.start).toHaveBeenCalledOnce();
  });
  it('ouvre le planning depuis le diagnostic, puis revient au choix de la semaine par le logo', async () => {
    session.identity.set(identity);
    session.status.set('authenticated');
    listSites.mockImplementationOnce(async () => {
      // La lecture du jeton reconstruit l'identité avec les mêmes valeurs.
      session.identity.set({ ...identity });
      return [demoSite];
    });
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    const router = TestBed.inject(Router);

    const planning = element.querySelector<HTMLAnchorElement>('nav a[href="/planning"]');
    assert.isNotNull(planning);
    expect(planning.textContent?.trim()).toBe('Planning');
    planning.click();
    await fixture.whenStable();

    expect(planning.getAttribute('aria-current')).toBe('page');
    expect(listSites).toHaveBeenCalledOnce();
    const site = element.querySelector<HTMLSelectElement>('select[name="site"]');
    expect(site?.value).toBe(demoSite.id);
    const day = element.querySelector<HTMLInputElement>('input[type="date"]');
    assert.isNotNull(day);
    day.value = '2026-11-25';
    day.dispatchEvent(new Event('input', { bubbles: true }));
    element.querySelector('form')?.dispatchEvent(new Event('submit', { cancelable: true }));
    await fixture.whenStable();
    expect(router.url).toBe(`/planning?site=${demoSite.id}&semaine=2026-11-23`);
    expect(openPlanning).toHaveBeenCalledWith(demoSite.id, '2026-11-23');

    const logo = element.querySelector<HTMLAnchorElement>('a[aria-label="Trame, accueil"]');
    assert.isNotNull(logo);
    expect(logo.getAttribute('href')).toBe('/');
    logo.click();
    await fixture.whenStable();
    expect(router.url).toBe('/planning');
  });

  it('ouvre une comparaison par son adresse, et la lie au compte connecté (US-095)', async () => {
    session.identity.set(identity);
    session.status.set('authenticated');
    const fixture = TestBed.createComponent(App);
    const element = fixture.nativeElement as HTMLElement;
    const router = TestBed.inject(Router);
    const before = '019b0a10-0000-7000-8000-0000000000a1';
    const after = '019b0a10-0000-7000-8000-0000000000b2';

    await router.navigateByUrl(`/planning/comparaison?avant=${before}&apres=${after}`);
    await fixture.whenStable();

    expect(comparison.identify).toHaveBeenCalledWith(identity);
    expect(comparison.open).toHaveBeenCalledWith({ beforeId: before, afterId: after });
    expect(element.querySelector('[role="status"]')?.textContent?.trim()).toBe(
      'Lecture des deux plannings…',
    );
    expect(element.querySelector('nav a[href="/planning"]')?.getAttribute('aria-current')).toBe(
      'page',
    );

    comparison.phase.set('expired');
    await fixture.whenStable();
    expect(session.expire).toHaveBeenCalled();

    element.querySelector<HTMLButtonElement>('.space-logout')?.click();
    expect(comparison.disconnect).toHaveBeenCalled();
  });

  it('n’affiche aucun lien Planning à un employé', async () => {
    session.identity.set({ ...identity, roles: ['employee'] });
    session.status.set('authenticated');
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;

    expect(element.querySelector('nav a[href="/planning"]')).toBeNull();
    expect(listSites).not.toHaveBeenCalled();
  });

  it.each(['OPTIMAL', 'FEASIBLE', 'INFEASIBLE', 'UNKNOWN', 'CANCELLED'])(
    'présente honnêtement l’issue %s sans inventer de solution',
    async (status) => {
      session.identity.set(identity);
      session.status.set('authenticated');
      diagnostic.phase.set('result');
      diagnostic.run.set({
        id: 'diagnostic-A',
        status: 'SUCCEEDED',
        outcome: {
          result: {
            status,
            solution: ['OPTIMAL', 'FEASIBLE'].includes(status)
              ? { cost: 5, assignment: [1, 0, 2] }
              : null,
          },
          problem: {
            name: 'assignment-smoke-v1',
            costs: [
              [4, 1, 3],
              [2, 0, 5],
              [3, 2, 2],
            ],
          },
          parameters: { workers: 1, seed: 0, timeLimitSeconds: 5 },
        },
      });
      const fixture = TestBed.createComponent(App);
      await fixture.whenStable();
      const element = fixture.nativeElement as HTMLElement;
      expect(element.textContent).toContain(status);
      expect(element.querySelectorAll('table.assignments tbody tr').length).toBe(
        ['OPTIMAL', 'FEASIBLE'].includes(status) ? 3 : 0,
      );
      expect(element.querySelectorAll('tr-assignment-weave path.thread').length).toBe(
        ['OPTIMAL', 'FEASIBLE'].includes(status) ? 3 : 0,
      );
    },
  );

  describe('page du diagnostic aux couleurs du tissage', () => {
    const optimalRun = {
      id: 'diagnostic-A',
      status: 'SUCCEEDED',
      createdAt: '2026-11-15T18:00:02.000Z',
      finishedAt: '2026-11-15T18:00:03.400Z',
      outcome: {
        result: { status: 'OPTIMAL', solution: { cost: 5, assignment: [1, 0, 2] } },
        problem: {
          name: 'assignment-smoke-v1',
          costs: [
            [4, 1, 3],
            [2, 0, 5],
            [3, 2, 2],
          ],
        },
        parameters: { workers: 1, seed: 0, timeLimitSeconds: 5 },
      },
    };

    async function renderAsManager(run: unknown, phase = 'result'): Promise<HTMLElement> {
      session.identity.set(identity);
      session.status.set('authenticated');
      diagnostic.phase.set(phase);
      diagnostic.run.set(run);
      const fixture = TestBed.createComponent(App);
      await fixture.whenStable();
      return fixture.nativeElement as HTMLElement;
    }

    it('montre le logo dans le bandeau, sans le répéter aux lecteurs d’écran', async () => {
      const element = await renderAsManager(undefined, 'ready');

      const mark = element.querySelector<HTMLImageElement>('.diagnostic-band img.band-mark');
      expect(mark?.getAttribute('src')).toBe('/trame-mark.svg');
      expect(mark?.alt).toBe('');
      expect(element.querySelector('.diagnostic-band h1')?.textContent).toBe('Tester le moteur');
    });

    it('relie chaque tâche à son poste par un fil, et donne l’affectation en tableau aux lecteurs d’écran', async () => {
      const element = await renderAsManager(optimalRun);

      const weave = element.querySelector('tr-assignment-weave svg');
      expect(weave?.querySelectorAll('path.thread').length).toBe(3);
      expect(weave?.getAttribute('aria-hidden')).toBe('true');
      const table = element.querySelector('table.assignments');
      expect(table?.closest('details')).toBeNull();
      const rows = Array.from(table?.querySelectorAll('tbody tr') ?? []);
      const cellTexts = rows.map((row) =>
        Array.from(row.querySelectorAll('td'))
          .map((cell) => cell.textContent?.trim())
          .join(' '),
      );
      expect(cellTexts).toEqual(['Tâche A Poste 2', 'Tâche B Poste 1', 'Tâche C Poste 3']);
    });

    it('affiche l’issue, la durée réelle du calcul et son coût', async () => {
      const element = await renderAsManager(optimalRun);

      const facts = element.querySelector('.facts')?.textContent ?? '';
      expect(facts).toContain('Optimale');
      expect(facts).toContain('1,4 s');
      expect(element.querySelector('.fact-cost dd')?.textContent?.trim()).toBe('5');
    });

    it('n’invente pas de durée quand la fin du calcul n’est pas connue', async () => {
      const element = await renderAsManager({ ...optimalRun, finishedAt: undefined });

      expect(element.querySelector('.fact-duration')).toBeNull();
    });

    it('détaille les coûts du problème et marque les trois cases retenues', async () => {
      const element = await renderAsManager(optimalRun);

      const chosen = Array.from(element.querySelectorAll('table.costs td.chosen'));
      expect(chosen.map((cell) => cell.textContent?.trim())).toEqual([
        '1 (retenu)',
        '2 (retenu)',
        '2 (retenu)',
      ]);
      expect(element.querySelectorAll('table.costs tbody td').length).toBe(9);
    });

    it('marque l’étape du calcul comme en cours, et le statut comme un repère creux', async () => {
      const element = await renderAsManager(
        { ...optimalRun, status: 'RUNNING', outcome: undefined },
        'running',
      );

      const steps = Array.from(element.querySelectorAll('.steps li'));
      expect(steps.map((step) => step.className.trim())).toEqual(['done', 'current', '']);
      expect(element.querySelector('.diagnostic-band .status')?.classList.contains('running')).toBe(
        true,
      );
    });

    it('marque les trois étapes comme terminées une fois le résultat reçu', async () => {
      const element = await renderAsManager(optimalRun);

      const steps = Array.from(element.querySelectorAll('.steps li'));
      expect(steps.map((step) => step.className.trim())).toEqual(['done', 'done', 'done']);
      expect(element.querySelector('.diagnostic-band .status')?.classList.contains('running')).toBe(
        false,
      );
    });

    it('présente le diagnostic sans bandeau annonçant un planning en construction', async () => {
      const element = await renderAsManager(undefined, 'ready');

      expect(element.querySelector('.next-step')).toBeNull();
    });
  });
});
