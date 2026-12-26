import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  Injector,
  linkedSignal,
  resource,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { isDemoVisitor, WebSession } from '@trame/web/auth/data-access';
import {
  AdjustmentState,
  comparisonGap,
  currentModifications,
  PlanningState,
  readPlanningAddress,
  ScenarioEditing,
  ScenarioState,
} from '@trame/web/scheduling/data-access';
import { AdjustmentDrag } from './adjustment/adjustment-drag';
import { adjustmentChanges } from './adjustment/adjustment-changes';
import type { AdjustmentRemedy } from './adjustment/adjustment-notice';
import { AdjustmentPanel } from './adjustment/adjustment-panel';
import { AdjustmentSession } from './adjustment/adjustment-session';
import { FirstCalculation } from './first-calculation';
import { followedMedia } from './followed-media';
import { attemptMessage } from './planning-status';
import { planningView } from './planning-view';
import { gridChanges, versionLabel, weekDeltas } from './planning-versions';
import { calculationTimeLabel } from './comparison/calculation-proof';
import { PlanningWeekPicker } from './planning-week-picker';
import { ScenarioPanel } from './scenario/scenario-panel';
import {
  modificationCountLabel,
  scenarioRun,
  pageMessage,
  type RunFacts,
} from './scenario/scenario-run';
import { ProposalPanel } from './proposal/proposal-panel';
import { ProposalSession } from './proposal/proposal-session';
import { TeamGrid } from './team-grid';
import { weekHeading } from './week-heading';

/** Sous cette largeur, le choix d'un ajustement recouvre la page (`adjustment-panel.css`). */
const ADJUSTMENT_SHEET = '(max-width: 1100px)';

/**
 * Page Planning : `/planning?site=<uuid>&semaine=<lundi>`. Le dernier essai porte le message ;
 * le dernier planning exploitable porte les chiffres et la grille (maquette validée).
 */
@Component({
  selector: 'tr-planning-page',
  imports: [
    AdjustmentPanel,
    FirstCalculation,
    PlanningWeekPicker,
    ProposalPanel,
    RouterLink,
    ScenarioPanel,
    TeamGrid,
  ],
  templateUrl: './planning-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [AdjustmentSession, AdjustmentDrag, ProposalSession],
})
export class PlanningPage {
  protected readonly planning = inject(PlanningState);
  private readonly scenario = inject(ScenarioState);
  private readonly editing = inject(ScenarioEditing);
  protected readonly adjustments = inject(AdjustmentState);
  protected readonly adjusting = inject(AdjustmentSession);
  protected readonly drag = inject(AdjustmentDrag);
  protected readonly proposals = inject(ProposalSession);
  private readonly session = inject(WebSession);
  private readonly router = inject(Router);
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);
  private readonly panelOpener = viewChild<ElementRef<HTMLButtonElement>>('panelOpener');
  private readonly grid = viewChild(TeamGrid);
  private readonly query = toSignal(inject(ActivatedRoute).queryParamMap);

  protected readonly address = computed(() => {
    const query = this.query();
    return readPlanningAddress(query?.get('site') ?? null, query?.get('semaine') ?? null);
  });
  protected readonly hasRequestedWeek = computed(() => {
    const query = this.query();
    return query?.has('site') === true || query?.has('semaine') === true;
  });
  protected readonly weekStartsOn = computed(() => this.address()?.weekStartsOn ?? '');
  protected readonly heading = computed(() => {
    const address = this.address();
    const catalog = this.planning.catalog();
    return address && catalog ? weekHeading(address, catalog) : undefined;
  });
  // L’échec de cette lecture facultative laisse le dernier planning utilisable.
  protected readonly reference = resource({
    params: () => {
      const after = this.planning.latestSchedule();
      const id = after?.referenceGenerationId;
      return after && id ? { after, id } : undefined;
    },
    loader: async ({ params, abortSignal }) => {
      const before = await this.planning.readGeneration(params.id, abortSignal);
      const schedule = before.outcome?.result.schedule;
      if (before.id !== params.id || !schedule || comparisonGap(before, params.after)) {
        throw new Error('Référence incompatible');
      }
      return before;
    },
  });
  /** Un planning ajusté se compare à son calcul, plus au calcul d'avant (US-072). */
  protected readonly comparesCalculations = computed(
    () => !this.adjusting.isOpen() && !this.adjusting.isAdjusted(),
  );
  private readonly before = computed(() =>
    this.comparesCalculations() && this.reference.hasValue() ? this.reference.value() : undefined,
  );
  protected readonly changes = computed(() => {
    const before = this.before();
    const after = this.planning.latestSchedule();
    const catalog = this.planning.catalog();
    const draft = this.adjusting.draft();
    if (after && draft && this.adjusting.isAdjusted()) return adjustmentChanges(after, draft);
    return before && after && catalog ? gridChanges(before, after, catalog) : undefined;
  });
  protected readonly showBefore = linkedSignal({
    source: this.before,
    computation: () => false,
  });
  private readonly selected = computed(() =>
    this.showBefore() ? this.before() : this.planning.latestSchedule(),
  );
  protected readonly engine = computed(() => {
    const selected = this.selected();
    return selected && this.before() ? versionLabel(selected) : undefined;
  });
  private readonly earlierView = computed(() => {
    const before = this.adjusting.isAdjusted() ? this.planning.latestSchedule() : this.before();
    const catalog = this.planning.catalog();
    return before && catalog ? planningView(before, catalog) : undefined;
  });
  private readonly latestView = computed(() => {
    const after = this.planning.latestSchedule();
    const catalog = this.planning.catalog();
    return after && catalog ? planningView(after, catalog, this.adjusting.draft()) : undefined;
  });
  protected readonly view = computed(() =>
    this.showBefore() ? this.earlierView() : this.latestView(),
  );
  protected readonly deltas = computed(() => {
    const before = this.earlierView();
    const after = this.latestView();
    return before && after && !this.showBefore()
      ? weekDeltas(before.summary, after.summary)
      : undefined;
  });
  protected readonly comparisonQuery = computed(() => {
    const schedule = this.planning.latestSchedule();
    if (schedule?.referenceGenerationId === undefined) return undefined;
    return { avant: schedule.referenceGenerationId, apres: schedule.id };
  });
  /** Ce que le prochain calcul lira de différent du planning affiché (US-094). */
  protected readonly modifications = computed(() =>
    currentModifications(this.planning.latestSchedule(), this.scenario),
  );
  private readonly calculatedAt = computed(() => {
    const schedule = this.planning.latestSchedule();
    return schedule === null ? undefined : calculationTimeLabel(schedule);
  });
  private readonly runFacts = computed<RunFacts>(() => {
    const needs = this.scenario.needs();
    return {
      message: attemptMessage(
        this.planning.latestAttempt(),
        this.planning.request(),
        this.planning.latestSchedule() !== null,
        this.planning.limit(),
      ),
      hasSchedule: this.planning.latestSchedule() !== null,
      isCalculating: this.planning.isCalculating(),
      isSaving: this.scenario.saving(),
      isOverQuota: this.planning.limit()?.kind === 'quota',
      needsConfirmation: this.planning.request() === 'unconfirmed',
      // Des besoins illisibles ne sont pas des besoins absents : l'API tranchera.
      hasNeeds: needs === undefined || needs.saved().size > 0,
      modificationCount: this.modifications().length,
    };
  });
  protected readonly run = computed(() => scenarioRun(this.runFacts()));
  protected readonly modificationCount = computed(() =>
    modificationCountLabel(this.modifications().length, this.calculatedAt()),
  );
  protected readonly message = computed(() =>
    pageMessage(this.runFacts(), this.calculatedAt(), this.latestView()?.adjustment),
  );
  protected readonly isCalculating = this.planning.isCalculating;
  /** Un visiteur arrive pendant le calcul de son premier planning : l'écran l'explique (US-021). */
  protected readonly firstCalculation = computed(() => {
    const catalog = this.planning.catalog();
    const isWaiting = this.isCalculating() && this.planning.latestSchedule() === null;
    const isFollowed = this.message().action === undefined;
    if (!isDemoVisitor(this.session.identity()) || !isWaiting || !isFollowed) return undefined;
    if (catalog === undefined) return undefined;
    return {
      employeeCount: catalog.employees.length,
      positionCount: catalog.positions.length,
    };
  });
  protected readonly isSaving = computed(() => this.runFacts().isSaving);
  /** Le bouton de la page suit les mêmes conditions que celui du panneau ; il reste en place pendant un enregistrement. */
  protected readonly showsPageAction = computed(() => this.run().canRun || this.isSaving());
  protected readonly panelOpen = this.editing.isPanelOpen;
  /** Sans brouillon lu ou pendant un calcul, un ajustement ne pourrait pas être enregistré. */
  protected readonly canAdjust = computed(
    () =>
      this.adjusting.draft() !== undefined &&
      !this.adjusting.isOpen() &&
      !this.panelOpen() &&
      !this.isCalculating(),
  );
  protected readonly hasSheet = followedMedia(ADJUSTMENT_SHEET);
  /** La personne finit d'abord ce qu'elle fait : la proposition attend (#168). */
  protected readonly showsProposal = computed(() => this.canAdjust() && this.proposals.isOffered());
  protected readonly proposedCells = computed(() =>
    this.showsProposal() && !this.showBefore() ? this.proposals.cells() : undefined,
  );
  /** Le choix recouvre la page : ce qui est dessous sort du parcours au clavier. */
  protected readonly isCovered = computed(
    () =>
      this.hasSheet() &&
      (this.adjusting.target() !== undefined ||
        (this.showsProposal() && this.proposals.isReviewing())),
  );
  protected readonly rulesOpen = signal(false);

  constructor() {
    // Pont vers la façade : chaque nouvelle adresse ouvre sa semaine (lecture seule, aucun POST).
    effect(() => {
      const address = this.address();
      if (address === undefined) return;
      untracked(() => {
        void this.planning.open(address.siteId, address.weekStartsOn);
        void this.scenario.open(address.siteId, address.weekStartsOn);
      });
    });
    this.destroyRef.onDestroy(() => this.editing.closePanel());
  }

  /** Lance le calcul ou reprend son suivi, puis montre ce qu'il a changé. */
  protected async act(): Promise<void> {
    if (!this.run().canRun) return;
    const request = this.planning.request();
    const isConfirmed = request === 'unconfirmed';
    // Un calcul déjà demandé se retente ou se reprend tel quel : le manager a déjà répondu.
    const isAnswered = isConfirmed || request === 'lost' || request === 'interrupted';
    if (this.adjusting.isAdjusted() && !isAnswered) {
      this.planning.askToAbandonAdjustments();
      return;
    }
    this.adjusting.close();
    await this.calculate(isConfirmed);
  }

  private async calculate(abandonAdjustments: boolean): Promise<void> {
    const address = this.address();
    const previousId = this.planning.latestSchedule()?.id;
    if (this.runFacts().message.action === 'resume') await this.planning.resume();
    else await this.planning.generate({ abandonAdjustments });
    const comparison = this.comparisonQuery();
    const hasLeft = this.destroyRef.destroyed || this.address() !== address;
    if (hasLeft || comparison === undefined || comparison.apres === previousId) return;
    await this.router.navigate(['/planning/comparaison'], { queryParams: comparison });
  }

  /** Les modifications se comparent au dernier planning : c'est lui que la page montre alors. */
  protected openPanel(): void {
    this.showBefore.set(false);
    this.editing.openPanel();
  }

  /** Le bouton d'ouverture reprend le focus une fois la page de nouveau affichée. */
  protected closePanel(): void {
    this.editing.closePanel();
    afterNextRender(() => this.panelOpener()?.nativeElement.focus(), { injector: this.injector });
  }

  protected startAdjusting(): void {
    this.showBefore.set(false);
    this.adjusting.open();
  }

  /** Le bouton d'ouverture reprend le focus, une fois revenu au-dessus de la grille. */
  protected stopAdjusting(): void {
    this.adjusting.close();
    this.focusAdjustButton();
  }

  protected focusAdjustButton(): void {
    afterNextRender(() => this.grid()?.focusAdjustButton(), { injector: this.injector });
  }

  protected solveAdjustment(remedy: AdjustmentRemedy): void {
    this.adjusting.close();
    if (remedy === 'open-scenario') {
      this.reloadScenario();
      this.openPanel();
    } else {
      this.reload();
    }
  }

  protected reloadScenario(): void {
    const address = this.address();
    if (address !== undefined) void this.scenario.open(address.siteId, address.weekStartsOn);
  }

  protected reload(): void {
    const address = this.address();
    if (address === undefined) return;
    void this.planning.open(address.siteId, address.weekStartsOn);
    this.reloadScenario();
  }
}
