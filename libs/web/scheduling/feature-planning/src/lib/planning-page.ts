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
  absenceModifications,
  comparisonGap,
  PlanningState,
  readPlanningAddress,
  scenarioModifications,
  ScenarioState,
  slotModifications,
  type AnyModification,
} from '@trame/web/scheduling/data-access';
import { isoWeekNumber, shiftedWeek, weekRangeLabel } from './calendar';
import { FirstCalculation } from './first-calculation';
import { attemptMessage } from './planning-status';
import { planningView } from './planning-view';
import { gridChanges, versionLabel, weekDeltas } from './planning-versions';
import { calculationTimeLabel } from './comparison/calculation-proof';
import { PlanningWeekPicker } from './planning-week-picker';
import { ScenarioPanel } from './scenario/scenario-panel';
import {
  modificationCountLabel,
  scenarioRun,
  staleMessage,
  type RunFacts,
} from './scenario/scenario-run';
import { TeamGrid } from './team-grid';

/**
 * Page Planning : `/planning?site=<uuid>&semaine=<lundi>`. Le dernier essai porte le message ;
 * le dernier planning exploitable porte les chiffres et la grille (maquette validée).
 */
@Component({
  selector: 'tr-planning-page',
  imports: [FirstCalculation, PlanningWeekPicker, RouterLink, ScenarioPanel, TeamGrid],
  templateUrl: './planning-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PlanningPage {
  protected readonly planning = inject(PlanningState);
  private readonly scenario = inject(ScenarioState);
  private readonly session = inject(WebSession);
  private readonly router = inject(Router);
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);
  private readonly panelOpener = viewChild<ElementRef<HTMLButtonElement>>('panelOpener');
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
    if (address === undefined || catalog === undefined) return undefined;
    return {
      siteName: catalog.site.name,
      weekNumber: isoWeekNumber(address.weekStartsOn),
      rangeLabel: weekRangeLabel(address.weekStartsOn),
      previousWeek: { site: address.siteId, semaine: shiftedWeek(address.weekStartsOn, -1) },
      nextWeek: { site: address.siteId, semaine: shiftedWeek(address.weekStartsOn, 1) },
    };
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
  private readonly before = computed(() =>
    this.reference.hasValue() ? this.reference.value() : undefined,
  );
  protected readonly changes = computed(() => {
    const before = this.before();
    const after = this.planning.latestSchedule();
    const catalog = this.planning.catalog();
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
    const before = this.before();
    const catalog = this.planning.catalog();
    return before && catalog ? planningView(before, catalog) : undefined;
  });
  private readonly latestView = computed(() => {
    const after = this.planning.latestSchedule();
    const catalog = this.planning.catalog();
    return after && catalog ? planningView(after, catalog) : undefined;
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
  protected readonly modifications = computed<AnyModification[]>(() => {
    const schedule = this.planning.latestSchedule();
    const needs = this.scenario.needs();
    const rules = this.scenario.rules();
    const absences = this.scenario.absences();
    const slots = this.scenario.slots();
    if (schedule === null || !needs || !rules || !absences || !slots) return [];
    return [
      ...absenceModifications(schedule, absences.items()),
      ...scenarioModifications(schedule.problem, needs.saved(), rules.saved()),
      ...slotModifications(schedule.problem, slots.items()),
    ];
  });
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
      // Des besoins illisibles ne sont pas des besoins absents : l'API tranchera.
      hasNeeds: needs === undefined || needs.saved().size > 0,
      modificationCount: this.modifications().length,
    };
  });
  protected readonly run = computed(() => scenarioRun(this.runFacts()));
  protected readonly modificationCount = computed(() =>
    modificationCountLabel(this.modifications().length, this.calculatedAt()),
  );
  /** Un calcul en cours ou sans planning a sa propre phrase ; sinon, le planning peut dater. */
  protected readonly message = computed(() => {
    const facts = this.runFacts();
    const calculatedAt = this.calculatedAt();
    const isSettled = !facts.isCalculating && facts.message.tone === 'neutral';
    if (isSettled && calculatedAt !== undefined && facts.modificationCount > 0) {
      return staleMessage(facts, calculatedAt);
    }
    return facts.message;
  });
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
  protected readonly panelOpen = signal(false);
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
  }

  /** Lance le calcul ou reprend son suivi, puis montre ce qu'il a changé. */
  protected async act(): Promise<void> {
    if (!this.run().canRun) return;
    const address = this.address();
    const previousId = this.planning.latestSchedule()?.id;
    if (this.runFacts().message.action === 'resume') await this.planning.resume();
    else await this.planning.generate();
    const comparison = this.comparisonQuery();
    const hasLeft = this.destroyRef.destroyed || this.address() !== address;
    if (hasLeft || comparison === undefined || comparison.apres === previousId) return;
    await this.router.navigate(['/planning/comparaison'], { queryParams: comparison });
  }

  /** Les modifications se comparent au dernier planning : c'est lui que la page montre alors. */
  protected openPanel(): void {
    this.showBefore.set(false);
    this.panelOpen.set(true);
  }

  /** Le bouton d'ouverture reprend le focus une fois la page de nouveau affichée. */
  protected closePanel(): void {
    this.panelOpen.set(false);
    afterNextRender(() => this.panelOpener()?.nativeElement.focus(), { injector: this.injector });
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
