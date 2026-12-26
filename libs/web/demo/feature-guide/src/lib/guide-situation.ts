import { computed, inject, Injectable } from '@angular/core';
import { Router } from '@angular/router';
import type { ScheduleGenerationV1 } from '@trame/shared/contracts/scheduling';
import { DemoVisit } from '@trame/web/auth/data-access';
import {
  ComparisonState,
  currentModifications,
  PlanningState,
  type PlanningRequest,
  ScenarioState,
} from '@trame/web/scheduling/data-access';
import { findMission } from './mission';

/** L'écran affiché. `planning` : la semaine de la démonstration, la seule qui ait la mission. */
export type GuideLocation =
  { page: 'planning' | 'other-week' | 'elsewhere' } | { page: 'comparison'; afterId: string };

/** `modified` : la mission demande d'abord de revenir au scénario initial. */
export type ScenarioReadiness = 'waiting' | 'ready' | 'modified';

/** Le nom donné au site par le scénario initial ; un import en donne un autre (API, `demo/`). */
const INITIAL_SITE = 'Entrepôt de démonstration';
const FAILED_REQUESTS: ReadonlySet<PlanningRequest> = new Set([
  'lost',
  'interrupted',
  'rejected',
  'limited',
]);

/** Ce que le guide lit de la page, sans jamais le modifier. */
@Injectable({ providedIn: 'root' })
export class GuideSituation {
  private readonly router = inject(Router);
  private readonly planning = inject(PlanningState);
  private readonly scenario = inject(ScenarioState);
  private readonly comparison = inject(ComparisonState);

  readonly session = inject(DemoVisit).session;

  readonly location = computed<GuideLocation>(() => {
    const address = this.router.lastSuccessfulNavigation()?.finalUrl;
    if (address === undefined) return { page: 'elsewhere' };
    const path = this.router.serializeUrl(address).split('?')[0];
    const { site, semaine, apres } = address.queryParams;
    if (path === '/planning/comparaison') return { page: 'comparison', afterId: String(apres) };
    const session = this.session();
    const isOwnWeek = site === session?.siteId && semaine === session?.weekStartsOn;
    if (path !== '/planning') return { page: 'elsewhere' };
    return { page: isOwnWeek ? 'planning' : 'other-week' };
  });

  /** Les libellés de la démonstration, une fois son planning lu et affiché. */
  readonly ownCatalog = computed(() => {
    const catalog = this.planning.catalog();
    const isOwnSite = catalog !== undefined && catalog.site.id === this.session()?.siteId;
    if (this.location().page !== 'planning' || !isOwnSite) return undefined;
    return this.planning.phase() === 'ready' ? catalog : undefined;
  });

  readonly latestSchedule = this.planning.latestSchedule;

  /** La comparaison affichée, une fois lue. */
  readonly comparedPlans = computed(() => {
    const location = this.location();
    const generations = this.comparison.generations();
    const catalog = this.comparison.catalog();
    if (location.page !== 'comparison' || catalog === undefined) return undefined;
    return generations?.after.id === location.afterId ? { generations, catalog } : undefined;
  });

  /** Les absences enregistrées ; `undefined` tant qu'elles ne sont pas lues. */
  readonly absences = computed(() => {
    const absences = this.scenario.absences()?.items().absences;
    return absences ?? (this.scenario.phase() === 'unavailable' ? [] : undefined);
  });

  readonly readiness = computed<ScenarioReadiness>(() => {
    // Une comparaison existe : un nouveau calcul a déjà remplacé le planning de départ.
    if (this.location().page === 'comparison') return 'modified';
    const catalog = this.ownCatalog();
    if (catalog === undefined || this.scenario.phase() !== 'ready') return 'waiting';
    const schedule = this.latestSchedule();
    if (schedule === null) return this.planning.isCalculating() ? 'waiting' : 'modified';
    const isInitial = catalog.site.name === INITIAL_SITE && this.isUntouched(schedule);
    const hasMission = findMission(schedule, catalog) !== undefined;
    return isInitial && hasMission ? 'ready' : 'modified';
  });

  readonly calculation = computed<'ready' | 'running' | 'failed'>(() => {
    if (FAILED_REQUESTS.has(this.planning.request())) return 'failed';
    if (this.planning.isCalculating()) return 'running';
    // Un calcul fini sans planning laisse le précédent à l'écran.
    const hasNoResult = this.planning.latestAttempt()?.id !== this.latestSchedule()?.id;
    return hasNoResult ? 'failed' : 'ready';
  });

  /** Le premier planning de l'entrepôt, et rien de modifié ni de relancé depuis. */
  private isUntouched(schedule: ScheduleGenerationV1): boolean {
    const isCalculatedAgain =
      this.planning.isCalculating() || schedule.referenceGenerationId !== undefined;
    return !isCalculatedAgain && currentModifications(schedule, this.scenario).length === 0;
  }
}
