import { computed, DOCUMENT, inject, Injectable, signal } from '@angular/core';
import { Router } from '@angular/router';
import { ScenarioEditing } from '@trame/web/scheduling/data-access';
import { GuideMemory, type MissionProgress } from './guide-memory';
import type { Guess, GuideFacts, GuideStep } from './guide-messages';
import { GuideSituation } from './guide-situation';
import {
  coversMission,
  emptyPlaces,
  findMission,
  hasAbsence,
  type Mission,
  missionResult,
} from './mission';

/** `automatic` : première visite ou nouvel entrepôt. `asked` : demandé, donc jamais sans réponse. */
type GuideRequest = 'none' | 'automatic' | 'asked';

/**
 * Où en est le guide. Après « Suivant », l'étape se déduit de ce que la page montre : le panneau
 * ouvert, l'absence enregistrée, le nouveau planning. Le guide n'enregistre donc jamais rien.
 */
@Injectable({ providedIn: 'root' })
export class GuideProgress {
  private readonly situation = inject(GuideSituation);
  private readonly editing = inject(ScenarioEditing);
  private readonly router = inject(Router);
  private readonly memory = createMemory(inject(DOCUMENT).defaultView);

  private readonly request = signal<GuideRequest>(this.memory.isDismissed() ? 'none' : 'automatic');
  private readonly progress = signal<MissionProgress | undefined>(this.memory.progress());

  /** La mission commencée dans l'entrepôt actuel. */
  private readonly mission = computed(() => {
    const progress = this.progress();
    return progress?.siteId === this.situation.session()?.siteId ? progress : undefined;
  });

  /** Le planning calculé avec l'absence : celui de l'écran, ou celui de la comparaison. */
  private readonly solvedPlan = computed(() => {
    const mission = this.mission();
    if (mission === undefined) return undefined;
    const compared = this.situation.comparedPlans()?.generations.after;
    const plans = [compared, this.situation.latestSchedule()];
    return plans.find((plan) => plan && hasAbsence(plan, mission)) ?? undefined;
  });

  readonly wasAsked = computed(() => this.request() === 'asked');
  readonly needsReset = computed(
    () =>
      this.wasAsked() && this.mission() === undefined && this.situation.readiness() === 'modified',
  );

  private readonly step = computed<GuideStep | undefined>(() => {
    const mission = this.mission();
    if (mission === undefined) {
      const isOffered = this.request() !== 'none' && this.situation.readiness() === 'ready';
      return isOffered ? 'welcome' : undefined;
    }
    if (this.solvedPlan() !== undefined) return 'result';
    return this.situation.location().page === 'planning' ? this.planningStep(mission) : undefined;
  });

  /** Le guide est en cours, mais l'écran affiché n'est pas celui de son étape. */
  readonly isAway = computed(() => {
    if (this.mission() === undefined) return false;
    const location = this.situation.location();
    const solved = this.solvedPlan();
    if (solved !== undefined) {
      return location.page !== 'comparison' || location.afterId !== solved.id;
    }
    // Une comparaison en cours de lecture peut encore être celle de la mission.
    if (location.page === 'comparison') return this.situation.comparedPlans() !== undefined;
    return location.page !== 'planning';
  });

  /** La bulle à afficher et ses faits ; `undefined` : aucune. */
  readonly current = computed<{ step: GuideStep; facts: GuideFacts } | undefined>(() => {
    const step = this.step();
    if (step === undefined || this.isAway()) return undefined;
    const facts = step === 'result' ? this.resultFacts() : this.planningFacts();
    return facts === undefined ? undefined : { step, facts };
  });

  constructor() {
    const mission = this.mission();
    if (mission === undefined) return;
    this.suggestAbsence(mission);
    if (mission.isPanelOpen) this.editing.openPanel();
  }

  /** « Commencer », puis « Suivant » : les autres étapes avancent par un geste dans la page. */
  advance(): void {
    if (this.mission() === undefined) this.start();
    else this.change({ hasSeenGaps: true });
  }

  answer(guess: Guess): void {
    this.change({ guess });
  }

  /** Retient le panneau ouvert, pour le rouvrir à la reprise. */
  rememberPanel(isPanelOpen: boolean): void {
    const mission = this.mission();
    if (mission !== undefined && mission.isPanelOpen !== isPanelOpen) this.change({ isPanelOpen });
  }

  quit(): void {
    this.request.set('none');
    this.memory.setDismissed(true);
    this.save(undefined);
    this.editing.suggestAbsence(undefined);
  }

  restart(): void {
    this.quit();
    this.request.set('asked');
    this.memory.setDismissed(false);
  }

  /** Bouton « Guide » : reprend la mission en cours, ou en propose une. */
  async open(): Promise<void> {
    if (this.mission() !== undefined) {
      await this.resume();
      return;
    }
    this.request.set('asked');
    this.memory.setDismissed(false);
    if (this.situation.location().page !== 'planning') await this.goToPlanning();
  }

  /** Ramène à l'écran de l'étape en cours. */
  async resume(): Promise<void> {
    const solved = this.solvedPlan();
    if (solved !== undefined) {
      const queryParams = { avant: solved.referenceGenerationId, apres: solved.id };
      await this.router.navigate(['/planning/comparaison'], { queryParams });
      return;
    }
    const wasPanelOpen = this.mission()?.isPanelOpen === true;
    await this.goToPlanning();
    if (wasPanelOpen) this.editing.openPanel();
  }

  /** L'entrepôt est revenu à son point de départ : la mission attend son nouveau planning. */
  offerAgain(): void {
    this.request.set('automatic');
  }

  private planningStep(mission: MissionProgress): GuideStep | undefined {
    const absences = this.situation.absences();
    const catalog = this.situation.ownCatalog();
    if (absences === undefined || catalog === undefined) return undefined;
    const { timeZone } = catalog.site;
    if (absences.some((absence) => coversMission(absence, mission, timeZone))) return 'calculate';
    if (this.editing.isPanelOpen()) return 'declare';
    return mission.hasSeenGaps ? 'open-scenario' : 'gaps';
  }

  private planningFacts(): GuideFacts | undefined {
    const catalog = this.situation.ownCatalog();
    const schedule = this.situation.latestSchedule();
    if (catalog === undefined || schedule === null) return undefined;
    const mission = this.mission() ?? findMission(schedule, catalog);
    const employee = catalog.employees.find(({ id }) => id === mission?.employeeId);
    if (mission === undefined || employee === undefined) return undefined;
    return {
      employee,
      emptyPlaces: emptyPlaces(schedule, catalog),
      missionDay: mission.day,
      calculation: this.situation.calculation(),
    };
  }

  private resultFacts(): GuideFacts | undefined {
    const compared = this.situation.comparedPlans();
    const mission = this.mission();
    const employee = compared?.catalog.employees.find(({ id }) => id === mission?.employeeId);
    if (compared === undefined || mission === undefined || employee === undefined) return undefined;
    return {
      employee,
      emptyPlaces: [],
      missionDay: mission.day,
      calculation: 'ready',
      guess: mission.guess,
      result: missionResult(compared.generations, compared.catalog, mission),
    };
  }

  private start(): void {
    const catalog = this.situation.ownCatalog();
    const schedule = this.situation.latestSchedule();
    const session = this.situation.session();
    if (catalog === undefined || schedule === null || session === undefined) return;
    const mission = findMission(schedule, catalog);
    if (mission === undefined) return;
    // La fiche se prépare à l'ouverture du panneau : une fiche déjà ouverte garderait sa saisie.
    this.editing.closePanel();
    this.suggestAbsence(mission);
    this.save({ ...mission, siteId: session.siteId, hasSeenGaps: false, isPanelOpen: false });
  }

  private suggestAbsence({ employeeId, day }: Mission): void {
    this.editing.suggestAbsence({ employeeId, day, reason: 'OTHER' });
  }

  private change(changes: Partial<MissionProgress>): void {
    const mission = this.mission();
    if (mission !== undefined) this.save({ ...mission, ...changes });
  }

  private save(progress: MissionProgress | undefined): void {
    this.progress.set(progress);
    this.memory.saveProgress(progress);
  }

  private async goToPlanning(): Promise<void> {
    const session = this.situation.session();
    if (session === undefined) return;
    const queryParams = { site: session.siteId, semaine: session.weekStartsOn };
    await this.router.navigate(['/planning'], { queryParams });
  }
}

/** Certains réglages de confidentialité refusent jusqu'à la lecture de ces propriétés. */
function createMemory(window: Window | null): GuideMemory {
  try {
    return new GuideMemory(window?.localStorage, window?.sessionStorage);
  } catch {
    return new GuideMemory(undefined, undefined);
  }
}
