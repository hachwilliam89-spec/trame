import {
  computed,
  DestroyRef,
  effect,
  inject,
  Injectable,
  linkedSignal,
  untracked,
} from '@angular/core';
import type { ScheduleAdjustmentV1 } from '@trame/shared/contracts/scheduling';
import { WebSession } from '@trame/web/auth/data-access';
import {
  AdjustmentState,
  PlanningState,
  type DraftRevision,
} from '@trame/web/scheduling/data-access';
import { planningFacts } from '../planning-facts';
import {
  choiceView,
  possibleAdjustments,
  removalOf,
  type AdjustmentKind,
  type AdjustmentTarget,
} from './adjustment-choices';
import { savedNotice, type AdjustmentNotice } from './adjustment-notice';

const REVISION_TITLES: Record<DraftRevision, string> = {
  undo: 'Ajustement annulé',
  redo: 'Ajustement rétabli',
  abandon: 'Planning calculé rétabli',
};

/**
 * Où en est le manager qui ajuste le planning affiché (US-072) : la case choisie, ce qu'il veut en
 * faire et le dernier résultat. Fournie par la page : changer de planning remet tout à zéro.
 */
@Injectable()
export class AdjustmentSession {
  private readonly planning = inject(PlanningState);
  private readonly adjustments = inject(AdjustmentState);
  private readonly session = inject(WebSession);
  private readonly scheduleId = computed(() => this.planning.latestSchedule()?.id);

  private readonly openState = linkedSignal({ source: this.scheduleId, computation: () => false });
  private readonly targetState = linkedSignal<string | undefined, AdjustmentTarget | undefined>({
    source: this.scheduleId,
    computation: () => undefined,
  });
  private readonly kindState = linkedSignal<AdjustmentKind>(() =>
    this.target()?.employeeId === undefined ? 'fill' : 'give',
  );
  private readonly noticeState = linkedSignal<string | undefined, AdjustmentNotice | undefined>({
    source: this.scheduleId,
    computation: () => undefined,
  });

  readonly isOpen = this.openState.asReadonly();
  readonly target = this.targetState.asReadonly();
  readonly kind = this.kindState.asReadonly();
  readonly notice = this.noticeState.asReadonly();

  /** Le brouillon du planning affiché, une fois lu. */
  readonly draft = computed(() => {
    const draft = this.adjustments.draft();
    return draft?.generationId === this.scheduleId() ? draft : undefined;
  });
  readonly isAdjusted = computed(() => (this.draft()?.adjustments.length ?? 0) > 0);
  readonly facts = computed(() => {
    const generation = this.planning.latestSchedule();
    const catalog = this.planning.catalog();
    if (generation === null || catalog === undefined) return undefined;
    return planningFacts(generation, catalog, this.draft());
  });
  private readonly choices = computed(() => {
    const target = this.target();
    const facts = this.facts();
    if (target === undefined || facts === undefined) return [];
    return possibleAdjustments(this.kind(), target, facts);
  });
  /** Le retrait est jugé avec les choix : il dit quelles heures resteraient à compléter. */
  private readonly removals = computed(() => {
    const target = this.target();
    return target?.employeeId === undefined ? [] : [removalOf(target)];
  });
  /** Les choix jugés par le moteur ; `undefined` tant qu'il n'a pas répondu. */
  readonly verdicts = computed(() => {
    const facts = this.facts();
    const checks = this.adjustments.checks();
    if (this.target() === undefined || facts === undefined || checks === undefined) {
      return undefined;
    }
    const [removal] = this.removals().length > 0 ? checks : [];
    const verdicts = checks.slice(this.removals().length);
    return {
      hoursToComplete: removal?.violations.find((violation) => !violation.blocking),
      ...choiceView(this.choices(), verdicts, facts),
    };
  });

  /** L'élément de la grille choisi, qui reprend le focus au retour. */
  private trigger?: HTMLElement;

  constructor() {
    // Pont vers la façade : chaque planning calculé a son brouillon d'ajustements (lecture seule).
    effect(() => {
      const generationId = this.scheduleId();
      untracked(() => void this.adjustments.open(generationId));
    });
    effect(() => {
      if (this.adjustments.phase() === 'expired') untracked(() => this.session.expire());
    });
    inject(DestroyRef).onDestroy(() => void this.adjustments.open(undefined));
  }

  open(): void {
    this.openState.set(true);
    this.noticeState.set(undefined);
    this.adjustments.forgetFailure();
  }

  close(): void {
    this.openState.set(false);
    this.startOver();
  }

  /** Oublie le choix en cours et le dernier résultat. */
  startOver(): void {
    this.forgetTarget();
    this.noticeState.set(undefined);
    this.adjustments.forgetFailure();
  }

  pick(target: AdjustmentTarget, trigger: HTMLElement): Promise<void> {
    this.trigger = trigger;
    this.targetState.set(target);
    return this.verify();
  }

  choose(kind: AdjustmentKind): Promise<void> {
    this.kindState.set(kind);
    return this.verify();
  }

  /** Abandonne le choix en cours et rend l'élément qui l'avait ouvert. */
  back(): HTMLElement | undefined {
    const trigger = this.trigger;
    this.forgetTarget();
    this.adjustments.forgetFailure();
    return trigger;
  }

  async apply(adjustment: ScheduleAdjustmentV1): Promise<void> {
    this.noticeState.set(undefined);
    if (await this.adjustments.adjust(adjustment)) {
      this.forgetTarget();
      this.announce('Ajustement enregistré', adjustment);
    }
  }

  async revise(revision: DraftRevision): Promise<void> {
    const undone = this.draft()?.adjustments.at(-1);
    this.noticeState.set(undefined);
    this.forgetTarget();
    if (!(await this.adjustments.revise(revision))) return;
    const changed = { undo: undone, redo: this.draft()?.adjustments.at(-1), abandon: undefined };
    this.announce(REVISION_TITLES[revision], changed[revision]);
  }

  /** Relit le brouillon, puis reprend le choix en cours s'il a encore un sens. */
  async retry(): Promise<void> {
    await this.adjustments.reload();
    if (this.target() === undefined) return;
    if (this.isTargetStillThere()) await this.verify();
    else this.forgetTarget();
  }

  private async verify(): Promise<void> {
    this.noticeState.set(undefined);
    const choices = this.choices().map((choice) => choice.adjustment);
    await this.adjustments.check([...this.removals(), ...choices]);
  }

  private isTargetStillThere(): boolean {
    const target = this.target();
    const planned = this.facts()?.shifts.find(({ shift }) => shift.id === target?.shiftId);
    if (target === undefined || planned === undefined) return false;
    if (target.employeeId !== undefined) return planned.employeeIds.includes(target.employeeId);
    return planned.employeeIds.length < planned.shift.requiredCount;
  }

  private announce(title: string, adjustment: ScheduleAdjustmentV1 | undefined): void {
    const draft = this.draft();
    const facts = this.facts();
    if (draft === undefined || facts === undefined) return;
    this.noticeState.set(savedNotice(title, adjustment, draft, facts));
  }

  private forgetTarget(): void {
    this.trigger = undefined;
    this.targetState.set(undefined);
    this.adjustments.forgetChecks();
  }
}
