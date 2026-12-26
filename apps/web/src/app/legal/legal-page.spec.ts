import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import type { DemoSessionV1 } from '@trame/shared/contracts/demo';
import {
  DEMO_VISITOR_ROLE,
  DemoVisit,
  LastSpace,
  type WebIdentity,
  WebSession,
} from '@trame/web/auth/data-access';
import { ScenarioImport } from '@trame/web/demo/data-access';
import {
  ComparisonState,
  DiagnosticState,
  PlanningState,
  ScenarioState,
} from '@trame/web/scheduling/data-access';
import { App } from '../app';
import { appRoutes } from '../app.routes';
import { unreadAdjustments } from '../unread-adjustments.fixture';

const DEMO: DemoSessionV1 = {
  siteId: '0190f0a0-0000-7000-8000-0000000000d1',
  weekStartsOn: '2026-12-28',
  expiresAt: '2026-12-25T10:00:00Z',
};
const DEMO_ADDRESS = `/planning?site=${DEMO.siteId}&semaine=${DEMO.weekStartsOn}`;
const VISITOR: WebIdentity = {
  subject: DEMO.siteId,
  organizationId: DEMO.siteId,
  roles: [DEMO_VISITOR_ROLE],
};
const MANAGER: WebIdentity = {
  subject: 'manager-A',
  organizationId: 'organization-A',
  roles: ['manager'],
};

/** Une façade de page, sans donnée : ces tests portent sur la page légale et la coque. */
function idleState() {
  return {
    phase: signal('idle'),
    run: signal(undefined),
    historyExpired: signal(false),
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
  };
}

describe('Mentions légales (US-093)', () => {
  let fixture: ComponentFixture<App>;
  let page: HTMLElement;

  afterEach(() => page.remove());

  async function openApp(address: string, identity?: WebIdentity, demo?: DemoSessionV1) {
    const status = identity === undefined ? 'anonymous' : 'authenticated';
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [
        provideRouter(appRoutes),
        {
          provide: WebSession,
          useValue: { identity: signal(identity), status: signal(status), expire: vi.fn() },
        },
        {
          provide: DemoVisit,
          useValue: {
            isOpen: true,
            session: signal(demo),
            hasEnded: signal(false),
            busy: signal(undefined),
            failure: signal(undefined),
            waiting: signal(undefined),
          },
        },
        { provide: LastSpace, useValue: { read: vi.fn(), remember: vi.fn() } },
        { provide: ScenarioImport, useValue: { step: signal({ kind: 'choosing' }) } },
        { provide: DiagnosticState, useValue: idleState() },
        unreadAdjustments(),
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

  async function follow(name: string): Promise<void> {
    const links = Array.from(page.querySelectorAll('a'));
    const link = links.find((candidate) => candidate.textContent?.includes(name));
    assert.isDefined(link, `Lien « ${name} » introuvable`);
    link.click();
    await fixture.whenStable();
  }

  it('Sans compte ni démonstration : la page s’ouvre à son adresse', async () => {
    await openApp('/mentions-legales');

    expect(title()).toBe('Mentions légales');
    expect(page.textContent).toContain('William Hach');
    expect(page.textContent).toContain('OVH SAS');
    expect(page.textContent).toContain('Si vous importez un fichier Excel');
    expect(page.textContent).toContain('Si vous autorisez un assistant');
    expect(page.querySelector('tr-landing-page')).toBeNull();
    expect(page.textContent).not.toContain('Se déconnecter');
  });

  it('Depuis l’accueil : le lien y mène, la lecture commence au titre, et le retour ramène', async () => {
    await openApp('/');

    await follow('Mentions légales');
    expect(title()).toBe('Mentions légales');
    expect(document.activeElement).toBe(page.querySelector('h1'));

    await follow('Retour à l’accueil');
    expect(page.querySelector('tr-landing-page')).not.toBeNull();
  });

  it('Pendant une démonstration : le visiteur la retrouve après sa lecture', async () => {
    await openApp(DEMO_ADDRESS, VISITOR, DEMO);

    await follow('Mentions légales');
    expect(title()).toBe('Mentions légales');

    await follow('Retour à la démonstration');
    expect(TestBed.inject(Router).url).toBe(DEMO_ADDRESS);
  });

  it('Avec un compte : la page reste dans l’espace connecté', async () => {
    await openApp('/', MANAGER);

    await follow('Mentions légales');

    expect(title()).toBe('Mentions légales');
    expect(page.textContent).toContain('Se déconnecter');
  });
});
