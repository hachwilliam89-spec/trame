import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { problemTypes } from '@trame/shared/contracts/problem-types';
import type {
  AdjustmentProposalV1,
  ScheduleAdjustmentV1,
} from '@trame/shared/contracts/scheduling';
import { DEMO_VISITOR_ROLE, type WebIdentity, WebSession } from '@trame/web/auth/data-access';
import {
  AdjustmentState,
  PlanningHttpError,
  PlanningState,
  ProposalState,
  ScenarioState,
  type PlanningGateway,
  type ProposalGateway,
  type ScenarioGateway,
} from '@trame/web/scheduling/data-access';
import { PlanningPage } from '@trame/web/scheduling/feature-planning';
import {
  ADDRESS,
  CAMILLE,
  fakeAdjustments,
  fakePlanning,
  INES,
  judge,
  manager,
  PROPOSED_SWAP,
} from './adjusted-week.fixture';

const visitor: WebIdentity = {
  subject: 'visiteur',
  organizationId: 'org-A',
  roles: [DEMO_VISITOR_ROLE],
};
/** Camille Laurent garde 0 h : son contrat en demande 7 au minimum. */
const GIFT: ScheduleAdjustmentV1 = {
  removed: [{ shiftId: 'lundi', employeeId: CAMILLE }],
  added: [{ shiftId: 'lundi', employeeId: INES }],
};

function proposal(
  id: string,
  adjustment: ScheduleAdjustmentV1,
  facts: Partial<AdjustmentProposalV1> = {},
): AdjustmentProposalV1 {
  return {
    id,
    generationId: 'A',
    adjustment,
    status: 'PENDING',
    check: judge(adjustment),
    createdAt: '2026-12-26T19:00:00Z',
    ...facts,
  };
}

describe('Panneau « Claude propose un changement » (#168)', () => {
  const identity = signal<WebIdentity | undefined>(visitor);
  let drafts: ReturnType<typeof fakeAdjustments>;
  let offered: AdjustmentProposalV1[];
  let gateway: {
    proposals: ReturnType<typeof vi.fn<ProposalGateway['proposals']>>;
    dismissProposal: ReturnType<typeof vi.fn<ProposalGateway['dismissProposal']>>;
  };
  let state: ProposalState;
  let harness: RouterTestingHarness;
  let page: HTMLElement;

  beforeEach(async () => {
    const api = fakePlanning();
    drafts = fakeAdjustments();
    offered = [proposal('échange', PROPOSED_SWAP)];
    gateway = {
      proposals: vi.fn<ProposalGateway['proposals']>(async () => offered),
      dismissProposal: vi.fn<ProposalGateway['dismissProposal']>(async (dismissedId) => {
        offered = offered.filter(({ id }) => id !== dismissedId);
      }),
    };
    state = new ProposalState(gateway);
    identity.set(visitor);
    const planning = new PlanningState(api as unknown as PlanningGateway, () => 'clé');
    const scenario = new ScenarioState(api as unknown as ScenarioGateway);
    await planning.identify(manager);
    await scenario.identify(manager);
    await TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'planning', component: PlanningPage }]),
        { provide: WebSession, useValue: { identity, expire: vi.fn() } },
        { provide: PlanningState, useValue: planning },
        { provide: ScenarioState, useValue: scenario },
        { provide: AdjustmentState, useValue: new AdjustmentState(drafts) },
        { provide: ProposalState, useValue: state },
      ],
    }).compileComponents();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    state.leave();
    harness?.fixture.nativeElement.remove();
  });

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

  /** L'écran étroit, où le panneau devient une barre puis une feuille. */
  function useNarrowScreen(): void {
    const listeners = { addEventListener: vi.fn(), removeEventListener: vi.fn() };
    vi.stubGlobal('matchMedia', () => ({ matches: true, ...listeners }));
  }

  function text(element: Element | null | undefined): string {
    return (element?.textContent ?? '').replace(/\s+/g, ' ').trim();
  }

  function findPanel(): HTMLElement | null {
    return page.querySelector<HTMLElement>('tr-proposal-panel');
  }

  function panel(): HTMLElement {
    const found = findPanel();
    assert.isNotNull(found, 'Panneau absent');
    return found;
  }

  function title(): string {
    return text(panel().querySelector('h2'));
  }

  function findButton(name: string): HTMLButtonElement | undefined {
    return Array.from(page.querySelectorAll('button')).find((found) => text(found) === name);
  }

  async function press(name: string): Promise<void> {
    const found = findButton(name);
    assert.isDefined(found, `Bouton « ${name} » introuvable`);
    found.click();
    await settle();
  }

  function row(name: string): string {
    const rows = Array.from(page.querySelectorAll('.employee-row'));
    return text(rows.find((candidate) => text(candidate).startsWith(name)));
  }

  it('BDD Claude propose un échange : la page le montre, et le planning ne change pas', async () => {
    await openPage();

    expect(title()).toBe('Claude propose un changement');
    expect(text(panel().querySelector('h3'))).toBe('Échanger deux créneaux');
    expect(Array.from(panel().querySelectorAll('.proposal-moves li'), text)).toEqual([
      'Camille Laurent Laisse lundi 7 matin · Cariste Prend mardi 8 matin · Cariste 7 h, inchangé cette semaine · contrat 7–35 h',
      'Yanis Morel Laisse mardi 8 matin · Cariste Prend lundi 7 matin · Cariste 7 h, inchangé cette semaine · contrat 7–35 h',
    ]);
    expect(text(panel())).toContain('Possible, vérifié par le moteur');
    expect(text(panel())).toContain('Le planning ne change que si vous appliquez.');
    expect(row('Camille Laurent')).toMatch(/À céder.*Proposé/);
    expect(text(page.querySelector('.engine-pill'))).not.toContain('Ajusté à la main');
    expect(drafts.applyProposal).not.toHaveBeenCalled();
  });

  it('annonce la proposition sans prendre le focus', async () => {
    await openPage();

    const statuses = Array.from(page.querySelectorAll('[role="status"]'), text);
    expect(statuses).toContain('Claude propose un changement. Échanger deux créneaux.');
    expect(panel().contains(document.activeElement)).toBe(false);
  });

  it('BDD Appliquer : le planning est à jour, et le changement s’annule', async () => {
    await openPage();
    offered = [];

    await press('Appliquer');

    expect(drafts.applyProposal.mock.calls[0]?.slice(0, 3)).toEqual([
      'A',
      'échange',
      { expectedVersion: 0 },
    ]);
    expect(title()).toBe('Changement appliqué');
    expect(document.activeElement).toBe(panel().querySelector('h2'));
    expect(text(panel())).toContain(
      'Le planning est à jour Échange : Camille Laurent (lundi matin) et Yanis Morel (mardi matin).',
    );
    expect(row('Camille Laurent')).toMatch(/Retiré.*Ajouté/);
    expect(page.querySelector('.proposed-cell')).toBeNull();

    await press('Annuler ce changement');

    expect(drafts.reviseDraft.mock.calls[0]?.[1]).toBe('undo');
    expect(findPanel()).toBeNull();
    expect(row('Camille Laurent')).not.toContain('Ajouté');
    expect(document.activeElement).toBe(findButton('Ajuster à la main'));
  });

  it('Terminer : garde le changement et referme le panneau', async () => {
    await openPage();
    offered = [];
    await press('Appliquer');

    await press('Terminer');

    expect(findPanel()).toBeNull();
    expect(row('Camille Laurent')).toMatch(/Retiré.*Ajouté/);
    expect(drafts.reviseDraft).not.toHaveBeenCalled();
  });

  it('BDD Refuser : la proposition disparaît, le planning reste le même', async () => {
    await openPage();

    await press('Refuser');

    expect(gateway.dismissProposal.mock.calls[0]?.[0]).toBe('échange');
    expect(findPanel()).toBeNull();
    expect(page.querySelector('.proposed-cell')).toBeNull();
    expect(document.activeElement).toBe(findButton('Ajuster à la main'));
  });

  it('Refus perdu : le dit, et laisse réessayer', async () => {
    gateway.dismissProposal.mockRejectedValueOnce(new PlanningHttpError(502));
    await openPage();

    await press('Refuser');

    expect(text(panel().querySelector('[role="alert"]'))).toContain(
      'Votre refus n’est pas enregistré',
    );
    await press('Refuser');
    expect(findPanel()).toBeNull();
  });

  it('BDD Heures à compléter : prévient avant d’appliquer', async () => {
    offered = [proposal('don', GIFT)];

    await openPage();

    expect(text(panel().querySelector('h3'))).toBe('Donner un créneau');
    expect(text(panel())).toContain(
      'Camille Laurent Laisse lundi 7 matin · Cariste 7 h → 0 h cette semaine',
    );
    expect(text(panel())).toContain(
      'À compléter ensuite Camille Laurent passerait à 0 h. Son contrat en demande 7 h au minimum.',
    );
  });

  it('BDD Plusieurs propositions : une à la fois', async () => {
    offered = [proposal('échange', PROPOSED_SWAP), proposal('don', GIFT)];
    await openPage();
    expect(title()).toBe('Claude propose 2 changements');
    expect(text(panel())).toContain('Proposition 1 sur 2');

    await press('Suivante');
    expect(text(panel())).toContain('Proposition 2 sur 2');
    expect(text(panel().querySelector('h3'))).toBe('Donner un créneau');

    await press('Refuser');
    expect(gateway.dismissProposal.mock.calls[0]?.[0]).toBe('don');
    expect(title()).toBe('Claude propose un changement');
    expect(text(panel().querySelector('h3'))).toBe('Échanger deux créneaux');
  });

  it('BDD Proposition dépassée : ne peut plus être appliquée, seulement retirée', async () => {
    offered = [proposal('échange', PROPOSED_SWAP, { status: 'OUTDATED', check: null })];
    await openPage();

    expect(title()).toBe('Proposition dépassée');
    expect(text(panel())).toContain('Elle n’a pas été appliquée.');
    expect(findButton('Appliquer')).toBeUndefined();
    expect(page.querySelector('.proposed-cell')).toBeNull();

    await press('Retirer la proposition');
    expect(findPanel()).toBeNull();
  });

  it('BDD Planning modifié entre-temps : rien n’est appliqué, la proposition est dépassée', async () => {
    const type = problemTypes.proposalOutdated;
    drafts.applyProposal.mockRejectedValueOnce(new PlanningHttpError(409, undefined, { type }));
    await openPage();
    offered = [proposal('échange', PROPOSED_SWAP, { status: 'OUTDATED', check: null })];

    await press('Appliquer');

    expect(title()).toBe('Proposition dépassée');
    expect(drafts.draft).toHaveBeenCalledTimes(2);
  });

  it('planning modifié sans gêner la proposition : le dit, et laisse l’appliquer', async () => {
    const type = problemTypes.scheduleDraftChanged;
    drafts.applyProposal.mockRejectedValueOnce(new PlanningHttpError(409, undefined, { type }));
    await openPage();

    await press('Appliquer');
    expect(text(panel().querySelector('[role="alert"]'))).toContain(
      'Le planning a changé entre-temps',
    );

    await press('Appliquer');
    expect(title()).toBe('Changement appliqué');
  });

  it('Moteur indisponible : attend sa vérification avant de laisser appliquer', async () => {
    offered = [proposal('échange', PROPOSED_SWAP, { check: null })];

    await openPage();

    expect(text(panel())).toContain('Vérification en attente');
    expect(findButton('Appliquer')?.disabled).toBe(true);
    expect(findButton('Refuser')?.disabled).toBe(false);
  });

  it('laisse la place à l’ajustement à la main, puis revient', async () => {
    await openPage();

    await press('Ajuster à la main');
    expect(findPanel()).toBeNull();
    expect(page.querySelector('.proposed-cell')).toBeNull();

    await press('Terminer');
    expect(title()).toBe('Claude propose un changement');
  });

  it('avec un compte : aucun assistant ne peut proposer, la page ne demande rien', async () => {
    identity.set(manager);

    await openPage();

    expect(gateway.proposals).not.toHaveBeenCalled();
    expect(findPanel()).toBeNull();
  });

  it('BDD Téléphone : une barre, puis la proposition complète', async () => {
    useNarrowScreen();
    await openPage();
    expect(text(panel())).toBe(
      'Claude propose un changement Échanger deux créneaux : Camille Laurent et Yanis Morel. Voir la proposition',
    );

    await press('Voir la proposition');
    expect(document.activeElement).toBe(panel().querySelector('h2'));
    expect(text(panel())).toContain('Possible, vérifié par le moteur');
    expect(page.querySelector('.planning-main')?.hasAttribute('inert')).toBe(true);

    await press('Fermer');
    expect(document.activeElement).toBe(findButton('Voir la proposition'));
    expect(page.querySelector('.planning-main')?.hasAttribute('inert')).toBe(false);
  });

  it('Téléphone : la barre permet d’annuler le changement appliqué', async () => {
    useNarrowScreen();
    await openPage();
    await press('Voir la proposition');
    offered = [];

    await press('Appliquer');

    expect(title()).toBe('Changement appliqué');
    expect(findButton('Voir la proposition')).toBeUndefined();
    await press('Annuler ce changement');
    expect(findPanel()).toBeNull();
  });
});
