import { Location } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  signal,
  viewChild,
  DestroyRef,
} from '@angular/core';
import { DemoVisit, isDemoVisitor, LastSpace, WebSession } from '@trame/web/auth/data-access';
import {
  isActive,
  type IsActiveMatchOptions,
  Router,
  RouterLink,
  RouterLinkActive,
  RouterOutlet,
} from '@angular/router';
import {
  canManagePlanning,
  ComparisonState,
  DiagnosticState,
  forgetPlanningReturn,
  PlanningState,
  rememberPlanningReturn,
  ScenarioState,
} from '@trame/web/scheduling/data-access';
import { browserStorage } from './browser-storage';
import { demoPlanningQuery } from './demo/demo-address';
import { demoEndDay, demoEndLabel } from './demo/demo-end';
import { DemoBar } from './demo/demo-bar';
import { DEMO_ENDED, entryNotice } from './demo/demo-notice';
import { DemoGuide, GuideButton } from '@trame/web/demo/feature-guide';
import { LandingPage } from './landing/landing-page';
import { SpaceMenu } from './space/space-menu';
import { SpaceSwitch } from './space/space-switch';
import { ThemePreference } from './theme/theme-preference';
import { ThemeSwitch } from './theme/theme-switch';

const LEGAL_ADDRESS = '/mentions-legales';

/** Le planning et sa comparaison forment une seule rubrique, quels que soient leurs paramètres. */
const PLANNING_SECTION: IsActiveMatchOptions = {
  paths: 'subset',
  queryParams: 'ignored',
  matrixParams: 'ignored',
  fragment: 'ignored',
};

@Component({
  selector: 'tr-root',
  imports: [
    DemoBar,
    DemoGuide,
    GuideButton,
    RouterLink,
    RouterLinkActive,
    RouterOutlet,
    LandingPage,
    SpaceMenu,
    ThemeSwitch,
  ],
  templateUrl: './app.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class App {
  protected readonly session = inject(WebSession);
  protected readonly demo = inject(DemoVisit);
  private readonly lastSpace = inject(LastSpace);
  protected readonly spaces = inject(SpaceSwitch);
  private readonly router = inject(Router);
  protected readonly theme = inject(ThemePreference).theme;
  private readonly diagnostic = inject(DiagnosticState);
  private readonly planning = inject(PlanningState);
  private readonly comparison = inject(ComparisonState);
  private readonly scenario = inject(ScenarioState);
  protected readonly actionError = signal('');
  protected readonly canOpenPlanning = computed(() => canManagePlanning(this.session.identity()));
  /** L'accueil reste affiché jusqu'au planning : la page de diagnostic n'apparaît pas entre-temps. */
  protected readonly isOpeningDemo = signal(false);
  private readonly opensOnLegalPage = inject(Location).path().split('?')[0] === LEGAL_ADDRESS;
  private readonly isLegalAddress = isActive(LEGAL_ADDRESS, this.router);
  /** Avant la fin de la première navigation, seule l'adresse dit quelle page s'ouvre. */
  private readonly isLegalPage = computed(() => {
    const isFirstPageOpening = this.router.lastSuccessfulNavigation() === null;
    return this.isLegalAddress() || (isFirstPageOpening && this.opensOnLegalPage);
  });
  /** Les mentions légales se lisent sans compte ; toute autre page demande une session. */
  protected readonly isPageShown = computed(
    () =>
      this.isLegalPage() || (this.session.status() === 'authenticated' && !this.isOpeningDemo()),
  );
  private readonly main = viewChild.required<ElementRef<HTMLElement>>('main');
  private readonly guideButton = viewChild(GuideButton);
  protected readonly isVisitor = computed(() => isDemoVisitor(this.session.identity()));
  protected readonly isAccount = computed(
    () => this.session.status() === 'authenticated' && !this.isVisitor(),
  );
  protected readonly isAccountInDemo = computed(
    () => this.isVisitor() && this.spaces.hasAccountInDemo(),
  );
  protected readonly demoEndDay = computed(() => {
    const session = this.demo.session() ?? this.demo.waiting();
    return session === undefined ? undefined : demoEndDay(session);
  });
  /** Un visiteur a une seule semaine préparée : le menu la rouvre directement. */
  protected readonly planningQuery = computed(() => {
    const session = this.demo.session();
    return session === undefined ? null : demoPlanningQuery(session);
  });
  protected readonly planningSection = PLANNING_SECTION;
  protected readonly demoNotice = computed(() => {
    const failure = this.demo.failure();
    if (failure !== undefined) return entryNotice(failure);
    return this.demo.hasEnded() ? DEMO_ENDED : undefined;
  });
  protected readonly waitingDemoEnd = computed(() => {
    const session = this.demo.waiting();
    return session === undefined ? undefined : demoEndLabel(session);
  });
  protected readonly roleLabel = computed(() => {
    const roles = this.session.identity()?.roles ?? [];
    if (this.isVisitor()) return 'Visiteur';
    if (roles.includes('admin')) return 'Administrateur';
    if (roles.includes('manager')) return 'Manager';
    return 'Employé';
  });
  constructor() {
    effect(() => {
      const identity = this.session.identity();
      void this.diagnostic.identify(identity);
      void this.planning.identify(identity);
      void this.comparison.identify(identity);
      void this.scenario.identify(identity);
    });
    effect(() => {
      if (this.planning.phase() === 'expired') this.session.expire();
    });
    effect(() => {
      if (this.comparison.phase() === 'expired') this.session.expire();
    });
    effect(() => {
      if (this.scenario.phase() === 'expired') this.session.expire();
    });
    effect(() => {
      if (this.diagnostic.phase() === 'expired') this.session.expire();
    });
    inject(DestroyRef).onDestroy(() => {
      this.diagnostic.disconnect();
      this.planning.disconnect();
      this.comparison.disconnect();
      this.scenario.disconnect();
    });
  }
  protected async enterDemo(): Promise<void> {
    this.isOpeningDemo.set(true);
    const session = await this.demo.enter();
    if (session !== undefined) {
      this.spaces.rememberVisitor();
      await this.router.navigate(['/planning'], { queryParams: demoPlanningQuery(session) });
    }
    this.isOpeningDemo.set(false);
    // Le bouton pressé disparaît avec l'accueil : la lecture reprend au début du planning.
    if (session !== undefined) this.main().nativeElement.focus();
  }
  /** Pour dire dans le menu jusqu'à quand la démonstration d'un compte est disponible. */
  protected lookForDemo(): void {
    if (this.isAccount()) void this.demo.lookUp();
  }
  /** Le guide fermé, la lecture reprend au bouton qui le rouvre, sinon en haut de la page. */
  protected resumeReading(): void {
    if (this.guideButton()?.focus() !== true) this.main().nativeElement.focus();
  }
  protected async login(): Promise<void> {
    this.actionError.set('');
    this.spaces.forgetPendingLogout();
    const isLeavingDemo = this.isVisitor() || this.demo.hasEnded();
    if (isLeavingDemo) {
      forgetPlanningReturn(browserStorage());
    } else {
      rememberPlanningReturn(browserStorage(), location.pathname, location.search);
    }
    try {
      await this.session.login();
    } catch {
      this.actionError.set('La connexion est momentanément indisponible. Réessayez.');
    }
  }
  protected async logout(): Promise<void> {
    this.actionError.set('');
    forgetPlanningReturn(browserStorage());
    const hasLeft = await (this.isVisitor() ? this.spaces.logoutFromDemo() : this.closeAccount());
    if (!hasLeft) this.actionError.set('La déconnexion n’a pas pu aboutir. Réessayez.');
  }
  private async closeAccount(): Promise<boolean> {
    this.diagnostic.disconnect();
    this.planning.disconnect();
    this.comparison.disconnect();
    this.scenario.disconnect();
    // Avant la redirection : au retour, ni le compte ni la démonstration ne s'ouvrent seuls.
    this.lastSpace.remember('accueil');
    try {
      await this.session.logout();
      return true;
    } catch {
      this.lastSpace.remember('compte');
      return false;
    }
  }
}
