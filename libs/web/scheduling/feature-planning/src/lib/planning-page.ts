import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  linkedSignal,
  resource,
  signal,
  untracked,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import {
  comparisonGap,
  PlanningState,
  readPlanningAddress,
} from '@trame/web/scheduling/data-access';
import { isoWeekNumber, shiftedWeek, weekRangeLabel } from './calendar';
import { attemptMessage } from './planning-status';
import { planningView } from './planning-view';
import { gridChanges, versionLabel, weekDeltas } from './planning-versions';
import { PlanningWeekPicker } from './planning-week-picker';
import { TeamGrid } from './team-grid';

/**
 * Page Planning : `/planning?site=<uuid>&semaine=<lundi>`. Le dernier essai porte le message ;
 * le dernier planning exploitable porte les chiffres et la grille (maquette validée).
 */
@Component({
  selector: 'tr-planning-page',
  imports: [PlanningWeekPicker, RouterLink, TeamGrid],
  templateUrl: './planning-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PlanningPage {
  protected readonly planning = inject(PlanningState);
  private readonly query = toSignal(inject(ActivatedRoute).queryParamMap);

  protected readonly address = computed(() => {
    const query = this.query();
    return readPlanningAddress(query?.get('site') ?? null, query?.get('semaine') ?? null);
  });
  protected readonly hasRequestedWeek = computed(() => {
    const query = this.query();
    return query?.has('site') === true || query?.has('semaine') === true;
  });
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
  protected readonly message = computed(() =>
    attemptMessage(
      this.planning.latestAttempt(),
      this.planning.request(),
      this.planning.latestSchedule() !== null,
    ),
  );
  protected readonly rulesOpen = signal(false);

  constructor() {
    // Pont vers la façade : chaque nouvelle adresse ouvre sa semaine (lecture seule, aucun POST).
    effect(() => {
      const address = this.address();
      if (address === undefined) return;
      untracked(() => void this.planning.open(address.siteId, address.weekStartsOn));
    });
  }

  protected act(): void {
    const action = this.message().action;
    if (action === 'generate') void this.planning.generate();
    if (action === 'resume') void this.planning.resume();
  }

  protected reload(): void {
    const address = this.address();
    if (address !== undefined) void this.planning.open(address.siteId, address.weekStartsOn);
  }
}
