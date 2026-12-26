import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import type { DemoScenarioImportV1, DemoSessionV1 } from '@trame/shared/contracts/demo';
import {
  type DemoGateway,
  DemoHttpError,
  DemoVisit,
  LastSpace,
  type IdentityDriver,
  WebSession,
} from '@trame/web/auth/data-access';
import { type ScenarioFileReading, ScenarioImport } from '@trame/web/demo/data-access';
import {
  ComparisonState,
  DiagnosticState,
  PLANNING_RETURN_KEY,
  PlanningState,
  ScenarioState,
} from '@trame/web/scheduling/data-access';
import { App } from '../app';
import { appRoutes } from '../app.routes';
import { PageLoader } from '../space/page-loader';
import { unreadAdjustments } from '../unread-adjustments.fixture';

const FIRST: DemoSessionV1 = {
  siteId: '0190f0a0-0000-7000-8000-0000000000d1',
  weekStartsOn: '2026-12-28',
  expiresAt: '2026-12-25T10:00:00Z',
};
const RENEWED: DemoSessionV1 = { ...FIRST, siteId: '0190f0a0-0000-7000-8000-0000000000d2' };
const FIRST_ADDRESS = `/planning?site=${FIRST.siteId}&semaine=${FIRST.weekStartsOn}`;
const RENEWED_ADDRESS = `/planning?site=${RENEWED.siteId}&semaine=${RENEWED.weekStartsOn}`;

const openSignInPage = vi.fn<IdentityDriver['login']>();
const loadPage = vi.fn<PageLoader['open']>();
const anonymousDriver: IdentityDriver = {
  initialize: async () => false,
  identity: () => undefined,
  accessToken: async () => '',
  login: openSignInPage,
  reconnect: async () => undefined,
  logout: async () => undefined,
  onExpired: () => undefined,
};

const VALID_FILE: ScenarioFileReading = {
  kind: 'read',
  scenario: { absences: [] } as unknown as DemoScenarioImportV1,
  rowNumbers: {
    positions: [],
    shiftTemplates: [],
    employees: [],
    qualifications: [],
    needs: [],
    absences: [],
  },
};

const account: IdentityDriver = {
  ...anonymousDriver,
  initialize: async () => true,
  identity: () => ({
    subject: 'compte',
    organizationId: '0190f0a0-0000-7000-8000-0000000000a1',
    roles: ['manager'],
  }),
};

/** Une façade de page, sans donnée : ces tests portent sur la coque. */
function idleState() {
  return {
    phase: signal('idle'),
    identify: vi.fn(async () => undefined),
    disconnect: vi.fn(),
    open: vi.fn(async () => undefined),
    listSites: vi.fn(async () => []),
    catalog: signal(undefined),
    latestAttempt: signal(null),
    latestSchedule: signal(null),
    request: signal('idle'),
    limit: signal(undefined),
    isCalculating: signal(false),
    needs: signal(undefined),
    rules: signal(undefined),
    absences: signal(undefined),
    slots: signal(undefined),
    saving: signal(false),
    run: signal(undefined),
    historyExpired: signal(false),
  };
}

/** Un entrepôt sans calcul : l'en-tête de la semaine s'affiche, avec ses boutons. */
function openedPlanning() {
  return {
    ...idleState(),
    phase: signal('ready'),
    catalog: signal({
      site: { name: 'Entrepôt' },
      employees: [],
      positions: [],
      shiftTemplates: [],
    }),
  };
}

/** Un import dont le fichier est toujours valide : ces tests portent sur le bandeau. */
function scenarioImportFor(visit: DemoVisit): ScenarioImport {
  const reader = { read: async () => VALID_FILE };
  const api = {
    check: async () => ({
      summary: { employeeCount: 1, positionCount: 1, shiftTemplateCount: 1, requiredPlaceCount: 1 },
      warnings: [],
    }),
    import: async () => RENEWED,
  };
  return new ScenarioImport(reader, api, visit, () => 'cle-import');
}

describe('Parcours du visiteur (US-021)', () => {
  let api: { [Method in keyof DemoGateway]: ReturnType<typeof vi.fn<DemoGateway[Method]>> };
  let web: WebSession;
  let fixture: ComponentFixture<App>;
  let page: HTMLElement;
  const lastSpace = new LastSpace(() => localStorage);

  beforeEach(async () => {
    openSignInPage.mockReset().mockResolvedValue(undefined);
    loadPage.mockReset();
    sessionStorage.clear();
    localStorage.clear();
    // jsdom n'ouvre pas les fenêtres natives ; leur comportement réel est vérifié en navigateur.
    HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
    HTMLDialogElement.prototype.close = function () {
      this.open = false;
    };
    api = {
      current: vi.fn(async () => undefined),
      enter: vi.fn(async () => FIRST),
      reset: vi.fn(async () => RENEWED),
    };
    web = new WebSession(anonymousDriver);
    await web.initialize();
  });

  afterEach(() => page.remove());

  async function openApp(isDemoOpen = true, address = '/', opensDemo = true): Promise<void> {
    let count = 0;
    const visit = new DemoVisit(api, web, () => `cle-${(count += 1)}`, isDemoOpen);
    await (opensDemo ? visit.restore() : visit.lookUp());
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [
        provideRouter(appRoutes),
        { provide: WebSession, useValue: web },
        { provide: DemoVisit, useValue: visit },
        { provide: LastSpace, useValue: lastSpace },
        { provide: PageLoader, useValue: { open: loadPage } },
        { provide: ScenarioImport, useValue: scenarioImportFor(visit) },
        { provide: DiagnosticState, useValue: idleState() },
        unreadAdjustments(),
        { provide: PlanningState, useValue: openedPlanning() },
        { provide: ComparisonState, useValue: idleState() },
        { provide: ScenarioState, useValue: idleState() },
      ],
    }).compileComponents();
    await TestBed.inject(Router).navigateByUrl(address);
    fixture = TestBed.createComponent(App);
    page = fixture.nativeElement as HTMLElement;
    document.body.append(page);
    await fixture.whenStable();
  }

  function text(element: Element | null | undefined): string {
    return (element?.textContent ?? '').replace(/\s+/g, ' ').trim();
  }

  async function press(name: string, root: ParentNode = page): Promise<void> {
    const buttons = Array.from(root.querySelectorAll('button'));
    const button = buttons.find((candidate) => text(candidate).startsWith(name));
    assert.isDefined(button, `Bouton « ${name} » introuvable`);
    button.click();
    await fixture.whenStable();
  }

  async function enterDemo(): Promise<void> {
    await openApp();
    await press('Essayer la démo');
  }

  it('Démo fermée : l’accueil n’en propose pas l’entrée et n’interroge pas l’API', async () => {
    await openApp(false);

    expect(text(page)).not.toContain('Essayer la démo');
    expect(api.current).not.toHaveBeenCalled();
  });

  it('Entrée sans inscription : le visiteur arrive sur son planning', async () => {
    await enterDemo();

    expect(TestBed.inject(Router).url).toBe(FIRST_ADDRESS);
    expect(text(page.querySelector('header'))).toContain('Visiteur');
    expect(text(page.querySelector('header'))).not.toContain('Diagnostic');
    const bar = text(page.querySelector('tr-demo-bar .demo-bar-line'));
    expect(bar).toContain('données fictives');
    expect(bar).toContain('25 décembre');
    expect(text(page)).not.toContain('Se déconnecter');
    expect(document.activeElement?.id).toBe('main');
  });

  it('Sur la comparaison : le menu garde « Planning » comme rubrique active', async () => {
    await enterDemo();

    await TestBed.inject(Router).navigateByUrl(
      '/planning/comparaison?avant=019b0a10-0000-7000-8000-0000000000a1&apres=019b0a10-0000-7000-8000-0000000000b2',
    );
    await fixture.whenStable();

    const planningLink = page.querySelector('nav a[href^="/planning"]');
    expect(planningLink?.getAttribute('aria-current')).toBe('page');
  });

  it('Ancienne adresse : un entrepôt remplacé mène à la démonstration en cours', async () => {
    api.current.mockResolvedValue(RENEWED);
    await openApp();

    await TestBed.inject(Router).navigateByUrl(FIRST_ADDRESS);

    expect(TestBed.inject(Router).url).toBe(RENEWED_ADDRESS);
  });

  it('Retour dans le même navigateur : la démonstration s’ouvre sans nouvelle entrée', async () => {
    api.current.mockResolvedValue(FIRST);

    await openApp();

    expect(TestBed.inject(Router).url).toBe(FIRST_ADDRESS);
    expect(api.enter).not.toHaveBeenCalled();
  });

  it('Capacité atteinte : l’accueil dit que rien n’est créé et laisse réessayer', async () => {
    api.enter.mockRejectedValueOnce(
      new DemoHttpError(503, {
        kind: 'capacity',
        retryAfterSeconds: 600,
        retryAt: '2026-12-24T12:10:00.000Z',
      }),
    );
    await enterDemo();

    const alert = page.querySelector('[role="alert"]');
    expect(text(alert)).toContain('Toutes les démonstrations sont occupées');
    expect(text(alert)).toContain('Rien n’a été créé. Réessayez à ');

    await press('Essayer la démo');
    expect(TestBed.inject(Router).url).toBe(FIRST_ADDRESS);
  });

  it('Fin de la démonstration : l’accueil l’annonce et permet d’en ouvrir une nouvelle', async () => {
    await enterDemo();

    web.expire();
    await fixture.whenStable();

    expect(page.querySelector('tr-demo-bar')).toBeNull();
    expect(text(page.querySelector('[role="alert"]'))).toContain(
      'Votre démonstration est terminée',
    );
    expect(text(page)).not.toContain('Votre session a expiré');
    await press('Essayer la démo');
    expect(page.querySelector('tr-demo-bar')).not.toBeNull();
  });

  it('Retour au scénario initial : demandé après confirmation, il ouvre le nouvel entrepôt', async () => {
    await enterDemo();
    const dialog = page.querySelector('dialog') as HTMLDialogElement;

    await press('Revenir au scénario initial');
    expect(dialog.open).toBe(true);
    await press('Garder mon scénario', dialog);
    expect(dialog.open).toBe(false);
    expect(api.reset).not.toHaveBeenCalled();

    await press('Revenir au scénario initial');
    await press('Revenir au scénario initial', dialog);
    expect(dialog.open).toBe(false);
    expect(TestBed.inject(Router).url).toBe(RENEWED_ADDRESS);
  });

  it('Import d’une équipe : le nouvel entrepôt remplace celui de l’adresse', async () => {
    await enterDemo();

    await press('Importer un fichier Excel');
    const dialog = page.querySelector('tr-scenario-import dialog') as HTMLDialogElement;
    expect(dialog.open).toBe(true);
    const field = dialog.querySelector('input[type=file]') as HTMLInputElement;
    Object.defineProperty(field, 'files', { value: [new File([], 'equipe.xlsx')] });
    field.dispatchEvent(new Event('change'));
    await vi.waitFor(() => expect(text(dialog)).toContain('Remplacer votre scénario ?'));
    await press('Remplacer et calculer', dialog);

    expect(dialog.open).toBe(false);
    expect(TestBed.inject(Router).url).toBe(RENEWED_ADDRESS);
    // Le bouton pressé a pu disparaître avec l'ancien entrepôt : la lecture reprend au planning.
    expect(document.activeElement).toBe(page.querySelector('tr-planning-route'));
  });

  it('Import d’une équipe : le bouton est sur le planning, avant « Modifier le scénario »', async () => {
    await enterDemo();

    const actions = Array.from(page.querySelectorAll('.week-heading button')).map(text);
    expect(actions).toEqual(['Importer un fichier Excel', 'Modifier le scénario']);
    expect(text(page.querySelector('tr-demo-bar'))).not.toContain('Importer');
  });

  it('Import d’une équipe : un compte ne voit pas le bouton sur son planning', async () => {
    web = new WebSession(account);
    await web.initialize();
    await openApp(true, FIRST_ADDRESS);

    const actions = Array.from(page.querySelectorAll('.week-heading button')).map(text);
    expect(actions).toEqual(['Modifier le scénario']);
    expect(page.querySelector('tr-scenario-import')).toBeNull();
  });

  it('Retour en échec : le scénario actuel reste ouvert, et l’écran le dit', async () => {
    await enterDemo();
    api.reset.mockRejectedValueOnce(new DemoHttpError(500));

    await press('Revenir au scénario initial');
    await press('Revenir au scénario initial', page.querySelector('dialog') as HTMLElement);

    expect(TestBed.inject(Router).url).toBe(FIRST_ADDRESS);
    expect(text(page.querySelector('tr-demo-bar [role="alert"]'))).toContain(
      'Votre scénario actuel est intact',
    );
  });
  it('Personne avec un compte : l’accueil propose de reprendre sa démo, puis l’ouvre', async () => {
    api.current.mockResolvedValue(FIRST);
    await openApp(true, '/', false);

    const hero = page.querySelector('.landing-hero');
    expect(text(hero)).toContain('Votre démo vous attend jusqu’au vendredi 25 décembre');
    expect(text(hero)).not.toContain('Essayer la démo');
    await press('Reprendre ma démo');

    expect(TestBed.inject(Router).url).toBe(FIRST_ADDRESS);
    expect(lastSpace.read()).toBe('demo');
  });

  it('Session expirée : l’accueil le dit et propose d’abord de se reconnecter', async () => {
    api.current.mockResolvedValue(FIRST);
    web.expire();
    await openApp(true, FIRST_ADDRESS, false);

    const hero = page.querySelector('.landing-hero') as HTMLElement;
    expect(text(hero)).toContain('Votre session a expiré');
    expect(Array.from(hero.querySelectorAll('button')).map(text)).toEqual([
      'Se connecter',
      'Reprendre ma démo',
    ]);
    history.replaceState(null, '', FIRST_ADDRESS);
    await press('Se connecter', hero);
    history.replaceState(null, '', '/');

    expect(sessionStorage.getItem(PLANNING_RETURN_KEY)).toContain(FIRST.siteId);
  });

  it('Service d’identification arrêté : l’accueil le dit et propose la démo', async () => {
    web = new WebSession({
      ...anonymousDriver,
      reconnect: () => Promise.reject(new TypeError('réseau')),
    });
    await web.reconnect();
    await openApp(true, '/', false);

    const hero = page.querySelector('.landing-hero');
    expect(text(hero)).toContain('Connexion indisponible');
    expect(text(hero)).toContain('Essayer la démo');
  });

  it('Déconnexion : le prochain chargement s’arrête à l’accueil, sauf si elle a échoué', async () => {
    const leave = vi.fn<IdentityDriver['logout']>().mockRejectedValueOnce(new Error('réseau'));
    web = new WebSession({ ...account, logout: leave });
    await web.initialize();
    await openApp(true, FIRST_ADDRESS);
    sessionStorage.setItem(PLANNING_RETURN_KEY, '/planning');

    await press('Se déconnecter');
    expect(lastSpace.read()).toBe('compte');
    await press('Se déconnecter');

    expect(lastSpace.read()).toBe('accueil');
    expect(sessionStorage.getItem(PLANNING_RETURN_KEY)).toBeNull();
  });

  it('Se connecter : la page d’identification s’ouvre sans confirmation ni adresse de la démo', async () => {
    // Une adresse retenue plus tôt ne doit pas resservir non plus.
    sessionStorage.setItem(PLANNING_RETURN_KEY, '/planning');
    await enterDemo();
    history.replaceState(null, '', FIRST_ADDRESS);

    await press('Se connecter', page.querySelector('tr-demo-bar') as HTMLElement);

    expect(openSignInPage).toHaveBeenCalledOnce();
    expect(sessionStorage.getItem(PLANNING_RETURN_KEY)).toBeNull();
    history.replaceState(null, '', '/');
  });

  it('Se connecter après la fin de la démo : son adresse n’est pas retenue pour le compte', async () => {
    await enterDemo();
    history.replaceState(null, '', FIRST_ADDRESS);
    web.expire();
    await fixture.whenStable();

    await press('Se connecter');

    expect(openSignInPage).toHaveBeenCalledOnce();
    expect(sessionStorage.getItem(PLANNING_RETURN_KEY)).toBeNull();
    history.replaceState(null, '', '/');
  });

  it('Connexion indisponible : le bandeau le dit, et la démonstration reste ouverte', async () => {
    openSignInPage.mockRejectedValueOnce(new Error('Service arrêté'));
    await enterDemo();

    await press('Se connecter', page.querySelector('tr-demo-bar') as HTMLElement);

    const alerts = page.querySelectorAll('[role="alert"]');
    expect(alerts.length).toBe(1);
    expect(alerts[0]?.closest('tr-demo-bar')).not.toBeNull();
    expect(text(alerts[0])).toContain('La connexion est momentanément indisponible. Réessayez.');
    expect(TestBed.inject(Router).url).toBe(FIRST_ADDRESS);

    await press('Se connecter', page.querySelector('tr-demo-bar') as HTMLElement);
    expect(page.querySelector('[role="alert"]')).toBeNull();
  });

  async function openAsAccount(driver: Partial<IdentityDriver> = {}): Promise<void> {
    web = new WebSession({ ...account, ...driver });
    await web.initialize();
    await openApp();
  }

  function menu(): HTMLElement {
    const element = page.querySelector<HTMLElement>('tr-space-menu');
    assert.isNotNull(element);
    return element;
  }

  it('Menu d’un compte : dit où l’on est, puis Échap le ferme et rend le focus', async () => {
    api.current.mockResolvedValue(FIRST);
    await openAsAccount();
    const button = menu().querySelector('button') as HTMLButtonElement;

    await press('Mon espace', menu());

    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(text(menu())).toContain('Connecté · Manager');
    expect(text(menu())).toContain('jusqu’au 25 décembre');
    expect(text(menu().querySelector('[aria-current="true"]'))).toContain('Mon espace');
    const logout = Array.from(menu().querySelectorAll('button')).at(-1) as HTMLButtonElement;
    logout.focus();
    logout.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await fixture.whenStable();
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(button);
  });

  it('Passer à la démo sans se déconnecter : elle s’ouvre dans une page neuve', async () => {
    await openAsAccount();

    await press('Mon espace', menu());
    await press('La démo', menu());

    expect(loadPage).toHaveBeenCalledWith(FIRST_ADDRESS);
    expect(lastSpace.read()).toBe('demo-compte');
    expect(web.identity()?.subject).toBe('compte');
  });

  it('Démo refusée : la personne reste dans son espace et lit pourquoi', async () => {
    api.enter.mockRejectedValueOnce(new DemoHttpError(429));
    await openAsAccount();
    lastSpace.remember('compte');

    await press('Mon espace', menu());
    await press('La démo', menu());

    expect(loadPage).not.toHaveBeenCalled();
    expect(lastSpace.read()).toBe('compte');
    expect(text(page.querySelector('main [role="alert"]'))).toContain(
      'Trop de démonstrations ouvertes',
    );
  });

  it('Démo ouverte depuis un compte : le bandeau ramène à son espace', async () => {
    lastSpace.remember('demo-compte');
    api.current.mockResolvedValue(FIRST);
    await openApp();

    expect(text(menu().querySelector('button'))).toContain('La démo');
    expect(text(page.querySelector('tr-demo-bar'))).not.toContain('Se connecter');
    await press('Revenir à mon espace', page.querySelector('tr-demo-bar') as HTMLElement);

    expect(openSignInPage).toHaveBeenCalledOnce();
  });

  it('Se déconnecter depuis la démo : demande la fermeture de la session du compte', async () => {
    const reconnect = vi.fn<IdentityDriver['reconnect']>().mockRejectedValueOnce(new Error('x'));
    web = new WebSession({ ...anonymousDriver, reconnect });
    await web.initialize();
    lastSpace.remember('demo-compte');
    api.current.mockResolvedValue(FIRST);
    await openApp();

    await press('La démo', menu());
    await press('Se déconnecter', menu());
    expect(lastSpace.read()).toBe('demo-compte');
    expect(text(page.querySelector('tr-demo-bar [role="alert"]'))).toContain('déconnexion');

    await press('Se déconnecter', menu());
    expect(lastSpace.read()).toBe('sortie');
  });

  it('Visiteur sans compte : aucun menu d’espace', async () => {
    await enterDemo();

    expect(page.querySelector('tr-space-menu')).toBeNull();
  });

  it('Employé : le même menu, sans la rubrique Planning', async () => {
    await openAsAccount({
      identity: () => ({ subject: 'employe', organizationId: 'org', roles: ['employee'] }),
    });

    await press('Mon espace', menu());

    expect(Array.from(menu().querySelectorAll('strong')).map(text)).toEqual([
      'Mon espace',
      'La démo',
      'Se déconnecter',
    ]);
    expect(page.querySelector('nav a[href^="/planning"]')).toBeNull();
  });

  it('Manager sans page demandée : il arrive sur « Planning », dont l’espace vide', async () => {
    await openAsAccount();

    expect(TestBed.inject(Router).url).toBe('/planning');
    expect(text(page.querySelector('main h1'))).toBe('Votre espace est encore vide');
    expect(text(page.querySelector('main'))).toContain('d’un site, de postes et d’une équipe');
    await press('Découvrir avec la démo');
    expect(loadPage).toHaveBeenCalledWith(FIRST_ADDRESS);
    const engineLink = page.querySelector<HTMLAnchorElement>('main a[href="/diagnostic"]');
    expect(text(engineLink)).toBe('Tester le moteur');
  });

  it('Espace vide, démo fermée : seul le test du moteur est proposé', async () => {
    web = new WebSession(account);
    await web.initialize();
    await openApp(false);

    const main = page.querySelector('main') as HTMLElement;
    expect(text(main)).toContain('Votre espace est encore vide');
    expect(text(main)).not.toContain('démo');
    expect(main.querySelector('a[href="/diagnostic"]')).not.toBeNull();
  });

  it('Employé sans page demandée : le message de l’espace vide ne lui est pas montré', async () => {
    await openAsAccount({
      identity: () => ({ subject: 'employe', organizationId: 'org', roles: ['employee'] }),
    });

    expect(TestBed.inject(Router).url).toBe('/diagnostic');
    expect(text(page)).not.toContain('Votre espace est encore vide');
  });
});
