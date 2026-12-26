import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import type { DemoSessionV1 } from '@trame/shared/contracts/demo';
import {
  DemoVisit,
  type IdentityDriver,
  LastSpace,
  type WebIdentity,
  WebSession,
} from '@trame/web/auth/data-access';
import { ScenarioImport } from '@trame/web/demo/data-access';
import {
  ComparisonState,
  DiagnosticState,
  PlanningHttpError,
  PlanningState,
  ScenarioState,
} from '@trame/web/scheduling/data-access';
import { App } from '../app';
import { appRoutes } from '../app.routes';
import {
  AFTER,
  BEFORE,
  fakeDemoApi,
  MONDAY,
  RENEWED_SITE,
  SITE,
  YANIS,
} from './demo-guide.fixture';
import { unreadAdjustments } from '../unread-adjustments.fixture';

const SESSION: DemoSessionV1 = {
  siteId: SITE,
  weekStartsOn: MONDAY,
  expiresAt: '2026-12-27T10:00:00Z',
};
const PLANNING = `/planning?site=${SITE}&semaine=${MONDAY}`;
const manager: WebIdentity = { subject: 'compte', organizationId: 'org-A', roles: ['manager'] };

/** Aucun fichier n'est importé dans ces tests. */
const noReader = {} as ConstructorParameters<typeof ScenarioImport>[0];
const noImport = {} as ConstructorParameters<typeof ScenarioImport>[1];

function driver(identity?: WebIdentity): IdentityDriver {
  return {
    initialize: async () => identity !== undefined,
    identity: () => identity,
    accessToken: async () => '',
    login: async () => undefined,
    reconnect: async () => undefined,
    logout: async () => undefined,
    onExpired: () => undefined,
  };
}

describe('Guide de la démonstration (US-097)', () => {
  let api: ReturnType<typeof fakeDemoApi>;
  let fixture: ComponentFixture<App>;
  let page: HTMLElement;

  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
    // jsdom n'ouvre pas les fenêtres natives ; leur comportement réel est vérifié en navigateur.
    HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
    HTMLDialogElement.prototype.close = function () {
      this.open = false;
      this.dispatchEvent(new Event('close'));
    };
    // jsdom ne met rien en page : tout élément présent y compte comme affiché.
    Element.prototype.scrollIntoView = () => undefined;
    vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue([{}] as never);
    api = fakeDemoApi();
  });

  afterEach(() => {
    page.remove();
    vi.restoreAllMocks();
  });

  async function openApp(address = PLANNING, identity?: WebIdentity): Promise<void> {
    const web = new WebSession(driver(identity));
    await web.initialize();
    const visits = {
      current: async () => SESSION,
      enter: async () => SESSION,
      reset: async () => {
        api.resetWarehouse();
        return { ...SESSION, siteId: RENEWED_SITE };
      },
    };
    const visit = new DemoVisit(visits, web, () => 'cle', true);
    await visit.restore();
    const diagnostic = {
      phase: signal('idle'),
      identify: async () => undefined,
      disconnect: () => undefined,
    };
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [
        provideRouter(appRoutes),
        { provide: WebSession, useValue: web },
        { provide: DemoVisit, useValue: visit },
        { provide: LastSpace, useValue: new LastSpace(() => localStorage) },
        {
          provide: ScenarioImport,
          useValue: new ScenarioImport(noReader, noImport, visit, () => 'cle'),
        },
        { provide: DiagnosticState, useValue: diagnostic },
        unreadAdjustments(),
        { provide: PlanningState, useValue: new PlanningState(api.gateway, () => 'cle') },
        { provide: ComparisonState, useValue: new ComparisonState(api.gateway) },
        { provide: ScenarioState, useValue: new ScenarioState(api.gateway) },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(App);
    page = fixture.nativeElement as HTMLElement;
    document.body.append(page);
    await TestBed.inject(Router).navigateByUrl(address);
    await settle();
  }

  /** Un rechargement : tout est recréé, sauf ce que le navigateur retient. */
  async function reload(): Promise<void> {
    const address = TestBed.inject(Router).url;
    page.remove();
    TestBed.resetTestingModule();
    await openApp(address);
  }

  async function settle(): Promise<void> {
    for (let turn = 0; turn < 3; turn += 1) {
      await new Promise((resolve) => setTimeout(resolve));
      await fixture.whenStable();
    }
  }

  function text(element: Element | null | undefined): string {
    return (element?.textContent ?? '').replace(/\s+/g, ' ').trim();
  }

  /** Le nom lu par un lecteur d'écran : sans les signes décoratifs. */
  function spokenName(button: HTMLButtonElement): string {
    const copy = button.cloneNode(true) as HTMLButtonElement;
    copy.querySelectorAll('[aria-hidden="true"]').forEach((sign) => sign.remove());
    return text(copy);
  }

  function bubble(): HTMLElement {
    const found = page.querySelector<HTMLElement>('tr-guide-bubble');
    assert.isNotNull(found, 'Bulle du guide absente');
    return found;
  }

  function isBubbleShown(): boolean {
    return page.querySelector('tr-guide-bubble') !== null;
  }

  function buttonNamed(name: string, root: ParentNode = page): HTMLButtonElement | undefined {
    const buttons = Array.from(root.querySelectorAll('button'));
    return buttons.find((candidate) => spokenName(candidate) === name);
  }

  async function press(name: string, root: ParentNode = page): Promise<void> {
    const button = buttonNamed(name, root);
    assert.isDefined(button, `Bouton « ${name} » introuvable`);
    button.click();
    await settle();
  }

  async function pressEscape(target: Element = document.body): Promise<void> {
    target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await settle();
  }

  async function reachDeclaration(): Promise<void> {
    await press('Commencer', bubble());
    await press('Suivant', bubble());
    await press('Modifier le scénario');
  }

  async function reachResult(): Promise<void> {
    await reachDeclaration();
    await press('Déclarer l’absence');
    await press('Optimiser');
  }

  it('BDD « Première visite » : annonce l’absence du cariste, sans bloquer la page', async () => {
    await openApp();

    expect(text(bubble())).toContain('Il manque quelqu’un mardi !');
    expect(text(bubble())).toContain('Yanis Morel, cariste');
    expect(buttonNamed('Non merci', bubble())).toBeDefined();
    expect(page.querySelector('dialog[open], [inert]')).toBeNull();
  });

  it('BDD « Accomplir la mission » : chaque geste mène à l’étape suivante, jusqu’au vrai résultat', async () => {
    await openApp();

    await press('Commencer', bubble());
    expect(text(bubble())).toContain('Étape 1 sur 5');
    expect(text(bubble())).toContain('une seule, samedi matin');
    await press('Suivant', bubble());
    expect(text(bubble())).toContain('Étape 2 sur 5');
    await press('Modifier le scénario');
    expect(text(bubble())).toContain('Étape 3 sur 5');
    await press('Déclarer l’absence');
    expect(text(bubble())).toContain('Étape 4 sur 5');
    await press('Oui', bubble());
    await press('Optimiser');

    expect(TestBed.inject(Router).url).toBe(`/planning/comparaison?avant=${BEFORE}&apres=${AFTER}`);
    expect(text(bubble())).toContain('Mission réussie !');
    expect(text(bubble())).toContain('Camille prend le matin. Vous aviez vu juste.');
  });

  it('BDD « Fiche préparée » : cariste, mardi et motif « Autre », rien d’enregistré avant le clic', async () => {
    await openApp();
    await reachDeclaration();

    const valueOf = (id: string) => page.querySelector<HTMLSelectElement>(`#${id}`)?.value;
    expect(valueOf('absence-employee')).toBe(YANIS);
    expect(valueOf('absence-first-day')).toBe('2026-12-29');
    expect(valueOf('absence-last-day')).toBe('2026-12-29');
    expect(valueOf('absence-reason')).toBe('OTHER');
    expect(api.declareAbsence).not.toHaveBeenCalled();

    await press('Déclarer l’absence');
    expect(api.declareAbsence).toHaveBeenCalledOnce();
    expect(valueOf('absence-reason')).toBe('LEAVE');
  });

  it('BDD « Un seul geste » : un enregistrement refusé garde la même étape et le message habituel', async () => {
    await openApp();
    await reachDeclaration();
    api.declareAbsence.mockRejectedValueOnce(new PlanningHttpError(503));

    await press('Déclarer l’absence');

    expect(text(bubble())).toContain('Étape 3 sur 5');
    expect(text(page.querySelector('tr-scenario-panel'))).toContain('n’est pas enregistrée');
  });

  it('BDD « Aucun remplaçant trouvé » : dit la place vide, sans annoncer une réussite', async () => {
    api.findNobody();
    await openApp();

    await reachResult();

    expect(text(bubble())).toContain('Il reste 1 place de cariste vide mardi.');
    expect(text(bubble())).not.toContain('Mission réussie');
  });

  it('BDD « Calcul impossible » : propose de réessayer ou de quitter', async () => {
    await openApp();
    await reachDeclaration();
    await press('Déclarer l’absence');
    api.start.mockRejectedValueOnce(new PlanningHttpError(422));

    await press('Optimiser');

    expect(text(bubble())).toContain('Pas de nouveau planning');
    await press('Quitter le guide', bubble());
    expect(isBubbleShown()).toBe(false);
  });

  it('BDD « Désactiver le guide » : fermé pour de bon, modifications gardées, bouton « Guide » présent', async () => {
    await openApp();
    await reachDeclaration();
    await press('Déclarer l’absence');

    await press('Quitter le guide', bubble());

    expect(isBubbleShown()).toBe(false);
    expect(text(page.querySelector('.absence-list'))).toContain('Yanis Morel');
    await reload();
    expect(isBubbleShown()).toBe(false);
    expect(buttonNamed('Guide')).toBeDefined();
  });

  it('BDD « Désactiver le guide » : « Non merci » et Échap le ferment aussi', async () => {
    await openApp();
    await press('Non merci', bubble());
    expect(isBubbleShown()).toBe(false);
    expect(document.activeElement).toBe(buttonNamed('Guide'));

    await press('Guide');
    expect(isBubbleShown()).toBe(true);
    await pressEscape();
    expect(isBubbleShown()).toBe(false);
  });

  it('Échap dans le panneau ferme le panneau seulement', async () => {
    await openApp();
    await reachDeclaration();

    await pressEscape(page.querySelector('#absence-employee') as Element);

    expect(page.querySelector('tr-scenario-panel')).toBeNull();
    expect(text(bubble())).toContain('Étape 2 sur 5');
  });

  it('BDD « Relancer après des modifications » : demande le retour au scénario initial', async () => {
    await openApp();
    await reachResult();

    await press('Recommencer', bubble());
    const dialog = page.querySelector('tr-demo-bar dialog') as HTMLDialogElement;
    expect(isBubbleShown()).toBe(false);
    expect(dialog.open).toBe(true);
    await press('Garder mon scénario', dialog);
    expect(isBubbleShown()).toBe(false);

    await TestBed.inject(Router).navigateByUrl(PLANNING);
    await settle();
    await press('Guide');
    expect(dialog.open).toBe(true);
    await press('Revenir au scénario initial', dialog);

    expect(TestBed.inject(Router).url).toContain(RENEWED_SITE);
    expect(text(bubble())).toContain('Il manque quelqu’un mardi !');
  });

  it('BDD « Relancer après un import » : ne se propose pas seul, et demande avant d’effacer', async () => {
    api.importWarehouse();
    await openApp();
    expect(isBubbleShown()).toBe(false);

    await press('Guide');

    expect(page.querySelector<HTMLDialogElement>('tr-demo-bar dialog')?.open).toBe(true);
  });

  it('BDD « Sortir du chemin » : « Reprendre le guide » ramène à l’étape en cours', async () => {
    await openApp();
    await reachDeclaration();

    await TestBed.inject(Router).navigateByUrl('/mentions-legales');
    await settle();
    expect(isBubbleShown()).toBe(false);
    await press('Reprendre le guide');

    expect(TestBed.inject(Router).url).toBe(PLANNING);
    expect(text(bubble())).toContain('Étape 3 sur 5');
    expect(page.querySelector('tr-scenario-panel')).not.toBeNull();
  });

  it('BDD « Page rechargée » : reprend à la même étape', async () => {
    await openApp();
    await reachDeclaration();

    await reload();
    expect(text(bubble())).toContain('Étape 3 sur 5');

    await press('Déclarer l’absence');
    await press('Oui', bubble());
    await press('Optimiser');
    await reload();
    expect(text(bubble())).toContain('Étape 5 sur 5');
    expect(text(bubble())).toContain('Vous aviez vu juste.');
  });

  it('BDD « Compte connecté » : ni bulle, ni bouton, et rien n’est enregistré', async () => {
    await openApp(PLANNING, manager);

    expect(isBubbleShown()).toBe(false);
    expect(buttonNamed('Guide')).toBeUndefined();
    expect(api.declareAbsence).not.toHaveBeenCalled();
  });

  it('BDD « Clavier et lecteur d’écran » : l’étape est annoncée et le focus suit le guide', async () => {
    await openApp();
    await press('Commencer', bubble());

    expect(document.activeElement).toBe(bubble().querySelector('h2'));
    await press('Suivant', bubble());
    expect(document.activeElement).toBe(buttonNamed('Modifier le scénario'));
    expect(text(page.querySelector('tr-demo-guide [role="status"]'))).toContain(
      'Étape 2 sur 5. Annoncez l’imprévu.',
    );

    await press('Modifier le scénario');
    await press('Déclarer l’absence');
    // Le vrai navigateur perd le focus quand la page du bouton pressé disparaît.
    (document.activeElement as HTMLElement).blur();
    await press('Optimiser');
    expect(document.activeElement).toBe(bubble().querySelector('h2'));
    await press('Recommencer', bubble());
    (document.activeElement as HTMLElement).blur();
    await press('Garder mon scénario');
    expect(document.activeElement?.id).toBe('main');
  });
});
