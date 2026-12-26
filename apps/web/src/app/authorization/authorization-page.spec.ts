import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import type { AssistantAuthorizationV1, DemoSessionV1 } from '@trame/shared/contracts/demo';
import {
  type DemoFailure,
  DemoHttpError,
  DemoVisit,
  LastSpace,
  WebSession,
} from '@trame/web/auth/data-access';
import { AssistantAuthorization } from '@trame/web/demo/data-access';
import {
  ComparisonState,
  DiagnosticState,
  PlanningState,
  ScenarioState,
} from '@trame/web/scheduling/data-access';
import { App } from '../app';
import { appRoutes } from '../app.routes';
import { PageLoader } from '../space/page-loader';

const DEMO: DemoSessionV1 = {
  siteId: '0190f0a0-0000-7000-8000-0000000000d1',
  weekStartsOn: '2026-12-28',
  expiresAt: '2026-12-27T13:20:00Z',
};
const CLAUDE: AssistantAuthorizationV1 = {
  applicationName: 'Claude',
  returnHost: 'claude.ai',
  isLocalProgram: false,
  canPropose: true,
};
const CLAUDE_CODE: AssistantAuthorizationV1 = {
  applicationName: 'Claude Code',
  returnHost: 'localhost',
  isLocalProgram: true,
  canPropose: true,
};
const READINGS = [
  'Lire la semaine, les postes, les créneaux et les compétences, avec leurs noms',
  'Lire le planning affiché, les places manquantes et les règles appliquées',
  'Lire les salariés sous un repère (S01, S02…), avec leurs compétences, leurs heures et la période de leurs absences',
];
const PROPOSAL =
  'Vous proposer des changements du planning, que vous seul pouvez appliquer dans Trame';
const RETURN_URL = 'https://trame.test/api/v1/oauth/auth/demande-1';

function idleState() {
  return { phase: signal('idle'), identify: vi.fn(async () => undefined), disconnect: vi.fn() };
}

describe('Page « Autoriser Claude sur ma démo ? » (#168)', () => {
  let fixture: ComponentFixture<App>;
  let page: HTMLElement;
  const waiting = signal<DemoSessionV1 | undefined>(undefined);
  const failure = signal<DemoFailure | undefined>(undefined);
  const visit = {
    isOpen: true,
    session: signal(undefined),
    hasEnded: signal(false),
    busy: signal(undefined),
    failure,
    waiting,
    prepare: vi.fn<() => Promise<DemoSessionV1 | undefined>>(),
    lookUp: vi.fn<() => Promise<void>>(),
  };
  const api = {
    describe: vi.fn<(id: string) => Promise<AssistantAuthorizationV1>>(),
    approve: vi.fn<(id: string) => Promise<string>>(),
    refuse: vi.fn<(id: string) => Promise<string>>(),
  };
  const openAddress = vi.fn<(address: string) => void>();

  beforeEach(() => {
    vi.resetAllMocks();
    waiting.set(DEMO);
    failure.set(undefined);
    api.describe.mockResolvedValue(CLAUDE);
    api.approve.mockResolvedValue(RETURN_URL);
    api.refuse.mockResolvedValue(RETURN_URL);
  });
  afterEach(() => page.remove());

  async function openApp(address = '/autoriser/demande-1'): Promise<void> {
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [
        provideRouter(appRoutes),
        {
          provide: WebSession,
          useValue: { identity: signal(undefined), status: signal('anonymous'), expire: vi.fn() },
        },
        { provide: DemoVisit, useValue: visit },
        {
          provide: AssistantAuthorization,
          useFactory: () => new AssistantAuthorization(api, visit),
        },
        { provide: PageLoader, useValue: { open: openAddress } },
        { provide: LastSpace, useValue: { read: vi.fn(), remember: vi.fn() } },
        { provide: DiagnosticState, useValue: idleState() },
        { provide: PlanningState, useValue: idleState() },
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

  function title(): string | undefined {
    return page.querySelector('h1')?.textContent?.trim();
  }

  function itemsOf(list: string): (string | undefined)[] {
    return Array.from(page.querySelectorAll(`${list} li`), (item) =>
      item.textContent?.trim().replace(/\s+/g, ' '),
    );
  }

  function button(name: string): HTMLButtonElement {
    const buttons = Array.from(page.querySelectorAll('button'));
    const found = buttons.find((candidate) => candidate.textContent?.trim() === name);
    assert.isDefined(found, `Bouton « ${name} » introuvable`);
    return found;
  }

  async function press(name: string): Promise<void> {
    button(name).click();
    await fixture.whenStable();
  }

  it('Démo ouverte : dit qui demande, ce qui sera lu et jusqu’à quand, puis autorise', async () => {
    await openApp();

    expect(title()).toBe('Autoriser Claude sur ma démo ?');
    expect(document.activeElement).toBe(page.querySelector('h1'));
    expect(page.textContent).toContain('claude.ai');
    expect(page.textContent).toMatch(/avec votre démo, dimanche 27 décembre/);
    expect(page.textContent).toContain('Les noms des salariés et les motifs d’absence');
    expect(page.textContent).toContain('transmis à Anthropic');
    expect(page.textContent).not.toContain('programme de cet ordinateur');
    expect(page.querySelector('tr-landing-page')).toBeNull();
    expect(page.querySelector('tr-demo-bar')).toBeNull();
    expect(api.approve).not.toHaveBeenCalled();

    await press('Autoriser');

    expect(api.approve).toHaveBeenCalledExactlyOnceWith('demande-1');
    expect(openAddress).toHaveBeenCalledExactlyOnceWith(RETURN_URL);
    expect(button('Refuser').disabled).toBe(true);
  });

  it('annonce tout ce que les outils donnent, planning et absences compris', async () => {
    await openApp();

    expect(itemsOf('.granted')).toEqual([...READINGS, PROPOSAL]);
    expect(itemsOf('.withheld')).toEqual([
      'Les noms des salariés et les motifs d’absence',
      'Le droit d’appliquer un changement ou de lancer un calcul',
    ]);
  });

  it('Demande de lecture seule : n’annonce aucun droit de proposer', async () => {
    api.describe.mockResolvedValue({ ...CLAUDE, canPropose: false });

    await openApp();

    expect(itemsOf('.granted')).toEqual(READINGS);
  });

  it('Refuser : revient dans l’assistant sans rien autoriser', async () => {
    await openApp();

    await press('Refuser');

    expect(api.approve).not.toHaveBeenCalled();
    expect(openAddress).toHaveBeenCalledExactlyOnceWith(RETURN_URL);
  });

  it('Demande de Claude Code : prévient qu’elle vient d’un programme de l’ordinateur', async () => {
    api.describe.mockResolvedValue(CLAUDE_CODE);

    await openApp();

    expect(title()).toBe('Autoriser Claude Code sur ma démo ?');
    expect(page.textContent).toContain('Cette demande vient d’un programme de cet ordinateur');
    expect(page.textContent).toContain('localhost, cet ordinateur');
  });

  it('Aucune démo ouverte : en propose une, puis demande l’accord', async () => {
    waiting.set(undefined);
    visit.prepare.mockResolvedValue(DEMO);
    visit.lookUp.mockImplementation(async () => waiting.set(DEMO));
    await openApp();
    expect(title()).toBe('Ouvrez une démo pour continuer');

    await press('Ouvrir une démo');

    expect(title()).toBe('Autoriser Claude sur ma démo ?');
    expect(document.activeElement).toBe(page.querySelector('h1'));
    expect(api.approve).not.toHaveBeenCalled();
  });

  it('Aucune démo ouverte : revient dans l’assistant, ou dit pourquoi elle ne s’ouvre pas', async () => {
    waiting.set(undefined);
    visit.prepare.mockImplementation(async () => {
      failure.set({ kind: 'too-many-entries' });
      return undefined;
    });
    await openApp();

    await press('Ouvrir une démo');
    expect(page.querySelector('[role=alert]')?.textContent).toContain('Trop de démonstrations');

    await press('Revenir à Claude');
    expect(api.refuse).toHaveBeenCalledExactlyOnceWith('demande-1');
    expect(openAddress).toHaveBeenCalledExactlyOnceWith(RETURN_URL);
  });

  it('Démo terminée pendant la lecture : en propose une autre', async () => {
    api.approve.mockRejectedValue(new DemoHttpError(401));
    visit.lookUp.mockImplementation(async () => waiting.set(undefined));
    await openApp();

    await press('Autoriser');

    expect(title()).toBe('Ouvrez une démo pour continuer');
    expect(openAddress).not.toHaveBeenCalled();
  });

  it('Demande expirée, à l’ouverture ou au moment de décider', async () => {
    api.approve.mockRejectedValue(new DemoHttpError(404));
    await openApp();

    await press('Autoriser');

    expect(title()).toBe('Cette demande a expiré');
    expect(page.textContent).toContain('Rien n’a été partagé');
    await press('Aller à l’accueil de Trame');
    expect(openAddress).toHaveBeenCalledExactlyOnceWith('/');
  });

  it('Panne : la décision n’est pas partie, et peut être refaite', async () => {
    api.approve.mockRejectedValueOnce(new DemoHttpError(503));
    await openApp();

    await press('Autoriser');
    expect(page.querySelector('[role=alert]')?.textContent).toContain('n’a pas été enregistré');

    await press('Autoriser');
    expect(openAddress).toHaveBeenCalledExactlyOnceWith(RETURN_URL);
  });

  it('Panne à l’ouverture : propose de relire la demande', async () => {
    api.describe.mockRejectedValueOnce(new DemoHttpError(502));
    await openApp();
    expect(title()).toBe('La demande n’a pas pu être lue');

    await press('Réessayer');

    expect(title()).toBe('Autoriser Claude sur ma démo ?');
  });

  it.each([
    ['/autoriser/refusee', 'Cette demande n’est pas acceptée'],
    ['/autoriser/expiree', 'Cette demande a expiré'],
    ['/autoriser/indisponible', 'La demande n’a pas pu être lue'],
  ])('%s : dit que rien n’a été partagé', async (address, expectedTitle) => {
    await openApp(address);

    expect(title()).toBe(expectedTitle);
    expect(page.textContent).toContain('Rien n’a été partagé');
    expect(api.describe).not.toHaveBeenCalled();
  });
});
