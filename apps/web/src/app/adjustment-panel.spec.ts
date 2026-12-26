import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { problemTypes } from '@trame/shared/contracts/problem-types';
import type { ScheduleGenerationV1 } from '@trame/shared/contracts/scheduling';
import { WebSession } from '@trame/web/auth/data-access';
import {
  AdjustmentState,
  PlanningHttpError,
  PlanningState,
  ScenarioState,
  type PlanningGateway,
  type ScenarioGateway,
} from '@trame/web/scheduling/data-access';
import { PlanningPage } from '@trame/web/scheduling/feature-planning';
import {
  ADDRESS,
  CAMILLE,
  fakeAdjustments,
  fakePlanning,
  FORKLIFT,
  generation,
  INES,
  judge,
  LUCAS,
  manager,
  MONDAY,
  MORNING,
  SITE,
  withoutLicence,
  YANIS,
} from './adjusted-week.fixture';
import { noProposals } from './unread-adjustments.fixture';

@Component({ template: 'Comparaison' })
class ComparisonStub {}

describe('Panneau « Ajuster à la main » (US-072)', () => {
  let api: ReturnType<typeof fakePlanning>;
  let drafts: ReturnType<typeof fakeAdjustments>;
  let harness: RouterTestingHarness;
  let page: HTMLElement;

  beforeEach(async () => {
    api = fakePlanning();
    drafts = fakeAdjustments();
    const planning = new PlanningState(api as unknown as PlanningGateway, () => 'clé');
    const scenario = new ScenarioState(api as unknown as ScenarioGateway);
    await planning.identify(manager);
    await scenario.identify(manager);
    await TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'planning', component: PlanningPage },
          { path: 'planning/comparaison', component: ComparisonStub },
        ]),
        { provide: WebSession, useValue: { identity: signal(undefined), expire: vi.fn() } },
        { provide: PlanningState, useValue: planning },
        { provide: ScenarioState, useValue: scenario },
        { provide: AdjustmentState, useValue: new AdjustmentState(drafts) },
        noProposals(),
      ],
    }).compileComponents();
  });

  afterEach(() => harness?.fixture.nativeElement.remove());

  async function openPage(): Promise<void> {
    harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(ADDRESS);
    page = harness.routeNativeElement as HTMLElement;
    document.body.append(harness.fixture.nativeElement);
    await settle();
  }

  async function settle(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve));
    await harness.fixture.whenStable();
  }

  async function startAdjusting(): Promise<void> {
    await openPage();
    await click(button(page, 'Ajuster à la main'));
  }

  function text(element: Element | null | undefined): string {
    return (element?.textContent ?? '').replace(/\s+/g, ' ').trim();
  }

  function findButton(root: ParentNode, name: string): HTMLButtonElement | undefined {
    return Array.from(root.querySelectorAll('button')).find(
      (candidate) => (candidate.getAttribute('aria-label') ?? text(candidate)) === name,
    );
  }

  function button(root: ParentNode, name: string): HTMLButtonElement {
    const found = findButton(root, name);
    assert.isDefined(found, `Bouton « ${name} » introuvable`);
    return found;
  }

  async function click(element: HTMLElement): Promise<void> {
    element.click();
    await settle();
  }

  function panel(): HTMLElement {
    const found = page.querySelector<HTMLElement>('tr-adjustment-panel');
    assert.isNotNull(found, 'Panneau absent');
    return found;
  }

  function row(name: string): HTMLElement {
    const found = Array.from(page.querySelectorAll<HTMLElement>('.employee-row')).find(
      (candidate) => text(candidate.querySelector('th')).startsWith(name),
    );
    assert.isDefined(found, `Ligne « ${name} » introuvable`);
    return found;
  }

  /** L'affectation de cette personne dans la grille. */
  async function pick(name: string): Promise<void> {
    const cell = row(name).querySelector<HTMLElement>('.shift');
    assert.isNotNull(cell, `${name} n’a pas d’affectation`);
    await click(cell);
  }

  async function pickOpenPlace(): Promise<void> {
    const place = page.querySelector<HTMLElement>('.open-places .shift');
    assert.isNotNull(place, 'Aucune place à pourvoir');
    await click(place);
  }

  function possible(): string[] {
    return Array.from(panel().querySelectorAll('.adjustment-choice')).map(text);
  }

  async function choose(name: string): Promise<void> {
    const found = Array.from(
      panel().querySelectorAll<HTMLButtonElement>('.adjustment-choice'),
    ).find((candidate) => text(candidate).startsWith(name));
    assert.isDefined(found, `Choix « ${name} » introuvable`);
    await click(found);
  }

  function refused(): string[] {
    return Array.from(panel().querySelectorAll('.adjustment-refused')).map(text);
  }

  function status(): string {
    return text(page.querySelector('.attempt p'));
  }

  it('BDD Ouvrir l’ajustement : distinct du scénario, avec les places à pourvoir', async () => {
    await startAdjusting();

    expect(text(panel().querySelector('h2'))).toBe('Ajuster à la main');
    expect(text(page.querySelector('.open-places'))).toContain('Places à pourvoir 1');
    expect(findButton(page, 'Ajuster à la main')).toBeUndefined();
    expect(findButton(page, 'Modifier le scénario')).toBeUndefined();
    expect(drafts.checkAdjustments).not.toHaveBeenCalled();
  });

  it('BDD Sans planning, il n’y a rien à ajuster', async () => {
    api.week.mockResolvedValue({ latestAttempt: null, latestSchedule: null });

    await openPage();

    expect(findButton(page, 'Ajuster à la main')).toBeUndefined();
  });

  it('BDD Choisir un remplaçant : heures avant et après, et raison de chaque refus', async () => {
    await startAdjusting();

    await pick('Camille Laurent');

    expect(text(panel())).toContain('Lundi matin · Cariste · 06 h–13 h 20');
    expect(possible()).toEqual(['Yanis Morel 7 h → 14 h Donner', 'Inès Fabre 0 h → 7 h Donner']);
    expect(refused()).toEqual(['Lucas Girard Sans CACES 3']);
    expect(text(panel())).toContain(
      'Camille Laurent passerait à 0 h. Son contrat en demande 7 h au minimum.',
    );
  });

  it('BDD Donner un créneau : enregistré tout de suite, marqué et annoncé', async () => {
    await startAdjusting();
    await pick('Camille Laurent');

    await choose('Inès Fabre');

    expect(drafts.adjust).toHaveBeenCalledOnce();
    expect(text(row('Camille Laurent'))).toContain('Retiré');
    expect(text(row('Camille Laurent'))).toContain('7 h à compléter');
    expect(text(row('Inès Fabre'))).toContain('Ajouté');
    const notice = panel().querySelector('[role="status"]');
    expect(text(notice)).toBe(
      'Ajustement enregistré Lundi matin : Camille Laurent → Inès Fabre. À compléter : Camille Laurent, 0 h sur 7 h au minimum.',
    );
    expect(text(page.querySelector('.engine-pill'))).toBe('Ajusté à la main · 1 ajustement');
    expect(status()).toBe(
      'Planning ajusté à la main. À compléter : Camille Laurent, 0 h sur 7 h au minimum.',
    );
  });

  it('BDD Retirer sans remplaçant : la place devient à pourvoir', async () => {
    await startAdjusting();
    await pick('Camille Laurent');

    await click(button(panel(), 'Retirer du planning, sans remplaçant'));

    expect(text(page.querySelector('.open-places'))).toContain('Places à pourvoir 2');
    expect(text(panel())).toContain('Lundi matin : Camille Laurent, retrait.');
  });

  it('BDD Affecter une place à pourvoir', async () => {
    await startAdjusting();
    await pickOpenPlace();

    expect(text(panel())).toContain('Place à pourvoir Mardi matin · Cariste');
    await choose('Inès Fabre');

    expect(text(page.querySelector('.open-places'))).toContain('Places à pourvoir 0');
    expect(status()).toBe('Planning ajusté à la main. Les 3 règles du moteur sont respectées.');
  });

  it('BDD Aucun remplaçant possible : le dit, avec les raisons', async () => {
    drafts.checkAdjustments.mockImplementation(async (_id, proposed) =>
      proposed.map(() => ({
        verdict: 'INFEASIBLE',
        accepted: false,
        violations: [withoutLicence],
        coverage: [],
      })),
    );
    await startAdjusting();

    await pickOpenPlace();

    expect(text(panel())).toContain('Aucun choix possible');
    expect(refused()).toEqual([
      '3 personnes sans l’habilitation demandée Camille Laurent, Inès Fabre, Lucas Girard',
    ]);
  });

  it('BDD Échanger deux créneaux en une fois', async () => {
    await startAdjusting();
    await pick('Camille Laurent');
    await click(button(panel(), 'Échanger'));

    expect(possible()).toEqual(['Yanis Morel Contre mardi matin · Cariste Échanger']);
    await choose('Yanis Morel');

    expect(drafts.adjust.mock.calls[0]?.[1].adjustment).toEqual({
      removed: [
        { shiftId: 'lundi', employeeId: CAMILLE },
        { shiftId: 'mardi', employeeId: YANIS },
      ],
      added: [
        { shiftId: 'lundi', employeeId: YANIS },
        { shiftId: 'mardi', employeeId: CAMILLE },
      ],
    });
  });

  it('BDD Déplacer vers une place à pourvoir', async () => {
    await startAdjusting();
    await pick('Camille Laurent');
    await click(button(panel(), 'Déplacer'));

    await choose('Mardi matin · Cariste');

    expect(text(panel())).toContain('Camille Laurent : lundi matin → mardi matin.');
  });

  it('BDD Ajustement refusé à l’enregistrement : cite la personne et les faits, rien ne change', async () => {
    const check = judge({ removed: [], added: [{ shiftId: 'mardi', employeeId: LUCAS }] });
    const type = problemTypes.adjustmentRefused;
    drafts.adjust.mockRejectedValue(new PlanningHttpError(422, undefined, { type, check }));
    await startAdjusting();
    await pickOpenPlace();

    await choose('Inès Fabre');

    expect(text(panel().querySelector('[role="alert"]'))).toBe(
      'Ajustement refusé Lucas Girard : Sans CACES 3. Le planning n’a pas changé.',
    );
    expect(text(page.querySelector('.engine-pill'))).toContain('Proposé par le moteur');
  });

  it('BDD Annuler, rétablir, puis revenir au planning calculé', async () => {
    await startAdjusting();
    expect(button(panel(), 'Annuler').disabled).toBe(true);
    await pick('Camille Laurent');
    await choose('Inès Fabre');

    await click(button(panel(), 'Annuler'));
    expect(text(row('Camille Laurent'))).not.toContain('Retiré');
    expect(text(panel())).toContain(
      'Ajustement annulé Lundi matin : Camille Laurent → Inès Fabre.',
    );

    await click(button(panel(), 'Rétablir'));
    expect(text(row('Camille Laurent'))).toContain('Retiré');

    await click(button(panel(), 'Revenir au planning calculé'));
    expect(text(panel())).toContain('Planning calculé rétabli');
    expect(status()).toBe('Planning proposé.');
  });

  it('BDD Retrouver ses ajustements en rouvrant la page', async () => {
    const adjustment = { removed: [], added: [{ shiftId: 'mardi', employeeId: INES }] };
    await drafts.adjust('A', { expectedVersion: 0, adjustment }, new AbortController().signal);

    await openPage();

    expect(text(row('Inès Fabre'))).toContain('Ajouté');
    expect(text(page.querySelector('.engine-pill'))).toBe('Ajusté à la main · 1 ajustement');
  });

  it('BDD Terminer : ferme le panneau, garde les ajustements et rend le focus', async () => {
    await startAdjusting();
    await pickOpenPlace();
    await choose('Inès Fabre');

    await click(button(panel(), 'Terminer'));

    expect(page.querySelector('tr-adjustment-panel')).toBeNull();
    expect(page.querySelector('.open-places')).toBeNull();
    expect(text(row('Inès Fabre'))).toContain('Ajouté');
    expect(document.activeElement).toBe(button(page, 'Ajuster à la main'));
  });

  it('BDD Planning modifié dans un autre onglet : refuse, puis affiche la version à jour', async () => {
    await startAdjusting();
    await pickOpenPlace();
    const type = problemTypes.scheduleDraftChanged;
    drafts.adjust.mockRejectedValueOnce(new PlanningHttpError(409, undefined, { type }));
    await choose('Inès Fabre');

    expect(text(panel().querySelector('[role="alert"]'))).toContain(
      'Le planning a changé entre-temps',
    );
    expect(possible()).toEqual([]);

    await click(button(panel(), 'Afficher la version à jour'));

    expect(drafts.draft).toHaveBeenCalledTimes(2);
    expect(text(panel().querySelector('[role="alert"]'))).toBe('');
  });

  it('BDD Moteur indisponible : le dit sans citer de règle, puis réessaie le même choix', async () => {
    await startAdjusting();
    const type = problemTypes.adjustmentCheckUnavailable;
    drafts.checkAdjustments.mockRejectedValueOnce(new PlanningHttpError(503, undefined, { type }));
    await pickOpenPlace();

    expect(text(panel().querySelector('[role="alert"]'))).toBe(
      'Vérification indisponible Le moteur ne répond pas. Rien n’est enregistré : le planning reste celui affiché. Réessayer',
    );
    expect(refused()).toEqual([]);

    await click(button(panel(), 'Réessayer'));

    expect(possible()).toEqual([
      'Camille Laurent 7 h → 14 h Affecter',
      'Inès Fabre 0 h → 7 h Affecter',
    ]);
  });

  it('BDD Scénario modifié depuis le calcul : demande de recalculer d’abord', async () => {
    api.coverage.mockResolvedValue({
      siteId: SITE,
      weekStartsOn: MONDAY,
      needs: [],
      revision: 2,
      updatedAt: null,
    });
    await startAdjusting();

    expect(text(panel().querySelector('[role="alert"]'))).toContain(
      'Le scénario a changé depuis ce calcul',
    );
    await click(button(panel(), 'Modifier le scénario'));

    expect(page.querySelector('tr-adjustment-panel')).toBeNull();
    expect(page.querySelector('tr-scenario-panel')).not.toBeNull();
  });

  it('BDD Relancer le calcul : demande confirmation avant d’abandonner les ajustements', async () => {
    await startAdjusting();
    await pickOpenPlace();
    await choose('Inès Fabre');
    await click(button(panel(), 'Terminer'));
    api.coverage.mockResolvedValue({
      siteId: SITE,
      weekStartsOn: MONDAY,
      needs: [{ date: MONDAY, shiftTemplateId: MORNING, positionId: FORKLIFT, requiredCount: 2 }],
      revision: 2,
      updatedAt: null,
    });
    await TestBed.inject(ScenarioState).open(SITE, MONDAY);
    await settle();

    await click(button(page, 'Optimiser'));
    expect(status()).toBe(
      'Relancer le calcul abandonne vos ajustements à la main. Ils ne pourront pas être retrouvés.',
    );
    expect(api.start).not.toHaveBeenCalled();

    await click(button(page, 'Garder mes ajustements'));
    expect(status()).toContain('À recalculer');

    await click(button(page, 'Optimiser'));
    await click(button(page, 'Abandonner et relancer'));
    expect(api.start).toHaveBeenCalledWith(
      expect.objectContaining({ abandonAdjustments: true }),
      'clé',
      expect.any(AbortSignal),
    );
  });

  it('reprend le suivi d’un calcul interrompu sans redemander de confirmation', async () => {
    await startAdjusting();
    await pickOpenPlace();
    await choose('Inès Fabre');
    await click(button(panel(), 'Terminer'));
    const running: ScheduleGenerationV1 = { ...generation('B'), status: 'RUNNING' };
    delete running.outcome;
    api.week.mockResolvedValue({ latestAttempt: running, latestSchedule: generation('A') });
    api.generation.mockResolvedValue(running);
    api.follow.mockRejectedValue(new Error('réseau'));
    await TestBed.inject(PlanningState).open(SITE, MONDAY);
    await settle();
    const callsBefore = api.follow.mock.calls.length;

    await click(button(page, 'Reprendre le suivi'));

    expect(api.follow.mock.calls.length).toBeGreaterThan(callsBefore);
    expect(status()).not.toContain('abandonne vos ajustements');
  });

  it('signale des ajustements illisibles, sans cacher le planning calculé', async () => {
    drafts.draft.mockRejectedValueOnce(new Error('réseau'));

    await openPage();

    expect(text(page)).toContain('Vos ajustements à la main n’ont pas pu être lus.');
    expect(findButton(page, 'Ajuster à la main')).toBeUndefined();

    await click(button(page, 'Relire les ajustements'));
    expect(findButton(page, 'Ajuster à la main')).toBeDefined();
  });

  it('BDD Au clavier : le choix mène au panneau, Échap revient à la case choisie', async () => {
    await startAdjusting();
    expect(document.activeElement).toBe(panel().querySelector('h2'));

    await pick('Camille Laurent');
    expect(document.activeElement).toBe(panel().querySelector('h2'));

    panel().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await settle();

    expect(document.activeElement).toBe(row('Camille Laurent').querySelector('.shift'));
    expect(page.querySelector('tr-adjustment-panel')).not.toBeNull();
  });

  describe('BDD Glisser une affectation', () => {
    beforeEach(() => {
      vi.stubGlobal('matchMedia', (condition: string) => ({
        matches: condition.includes('pointer: fine'),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }));
    });
    afterEach(() => vi.unstubAllGlobals());

    /** Les colonnes suivent le salarié : lundi est la première. */
    function cell(name: string, dayIndex: number): HTMLElement {
      const found = row(name).querySelectorAll<HTMLElement>('td')[dayIndex];
      assert.isDefined(found, 'Case absente');
      return found;
    }

    function shiftOf(name: string): HTMLElement {
      const found = row(name).querySelector<HTMLElement>('.shift');
      assert.isNotNull(found, `${name} n’a pas d’affectation`);
      return found;
    }

    async function send(type: string, element: HTMLElement): Promise<Event> {
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.assign(event, { dataTransfer: { setData: vi.fn(), effectAllowed: '' } });
      element.dispatchEvent(event);
      await settle();
      return event;
    }

    async function dropOn(element: HTMLElement): Promise<void> {
      await send('dragenter', element);
      expect((await send('dragover', element)).defaultPrevented).toBe(true);
      await send('drop', element);
    }

    it('signale sur ce jour les personnes possibles et refusées', async () => {
      await startAdjusting();

      await send('dragstart', shiftOf('Camille Laurent'));

      expect(text(cell('Inès Fabre', 0))).toContain('✓ Possible');
      expect(text(cell('Lucas Girard', 0))).toContain('✕ Habilitation');
      expect(text(cell('Lucas Girard', 1))).not.toContain('✕');
      expect(text(panel())).toContain('Survolez une personne');
    });

    it('dit au survol pourquoi une personne est refusée, ou ses heures si elle est possible', async () => {
      await startAdjusting();
      await send('dragstart', shiftOf('Camille Laurent'));

      await send('dragenter', cell('Lucas Girard', 0));
      expect(text(panel())).toContain('Lucas Girard : refusé Sans CACES 3.');

      await send('dragenter', cell('Inès Fabre', 0));
      expect(text(panel())).toContain('Inès Fabre : possible 0 h → 7 h');
    });

    it('enregistre un dépôt possible et laisse inchangé un dépôt refusé', async () => {
      await startAdjusting();
      await send('dragstart', shiftOf('Camille Laurent'));
      await dropOn(cell('Lucas Girard', 0));

      expect(text(panel().querySelector('[role="alert"]'))).toContain('Ajustement refusé');
      expect(row('Lucas Girard').querySelector('.shift')).toBeNull();
      expect(text(page)).not.toContain('✓ Possible');

      await send('dragstart', shiftOf('Camille Laurent'));
      await dropOn(cell('Inès Fabre', 0));

      expect(text(panel().querySelector('[role="status"]'))).toContain('Ajustement enregistré');
      expect(text(row('Inès Fabre'))).toContain('Ajouté');
      expect(text(row('Camille Laurent'))).toContain('Retiré');
    });

    it('affecte une place à pourvoir déposée sur une personne', async () => {
      await startAdjusting();
      const place = page.querySelector<HTMLElement>('.open-places .shift');
      assert.isNotNull(place);

      await send('dragstart', place);
      await dropOn(cell('Inès Fabre', 1));

      expect(text(row('Inès Fabre'))).toContain('Ajouté');
      expect(text(page.querySelector('.open-places'))).toContain('Places à pourvoir 0');
    });

    it('déplace vers une place à pourvoir, ou retire vers le reste de cette ligne', async () => {
      await startAdjusting();
      const place = () => page.querySelector<HTMLElement>('.open-places .shift');
      const openPlace = place();
      assert.isNotNull(openPlace);

      await send('dragstart', shiftOf('Camille Laurent'));
      await dropOn(openPlace);
      expect(drafts.adjust.mock.lastCall?.[1].adjustment).toEqual({
        removed: [{ shiftId: 'lundi', employeeId: CAMILLE }],
        added: [{ shiftId: 'mardi', employeeId: CAMILLE }],
      });

      const freeCell = page.querySelectorAll<HTMLElement>('.open-places td')[3];
      assert.isDefined(freeCell);
      await send('dragstart', shiftOf('Camille Laurent'));
      await dropOn(freeCell);
      expect(drafts.adjust.mock.lastCall?.[1].adjustment).toEqual({
        removed: [{ shiftId: 'mardi', employeeId: CAMILLE }],
        added: [],
      });
    });

    it('ignore un autre jour, un geste abandonné et un scénario modifié', async () => {
      await startAdjusting();
      await send('dragstart', shiftOf('Camille Laurent'));
      await dropOn(cell('Inès Fabre', 2));
      expect(drafts.adjust).not.toHaveBeenCalled();
      expect(text(page)).not.toContain('✓ Possible');

      await send('dragstart', shiftOf('Camille Laurent'));
      await send('dragend', shiftOf('Camille Laurent'));
      expect(text(page)).not.toContain('✓ Possible');

      api.coverage.mockResolvedValue({
        siteId: SITE,
        weekStartsOn: MONDAY,
        needs: [],
        revision: 2,
        updatedAt: null,
      });
      await TestBed.inject(ScenarioState).open(SITE, MONDAY);
      await settle();
      expect(shiftOf('Camille Laurent').getAttribute('draggable')).toBeNull();
    });
  });
});
