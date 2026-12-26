import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  Injector,
  input,
  output,
  untracked,
  viewChild,
} from '@angular/core';
import { AdjustmentState, type DraftRevision } from '@trame/web/scheduling/data-access';
import { contractRange } from '../absence-view';
import { durationLabel } from '../calendar';
import {
  plannedMinutesOf,
  removalOf,
  type AdjustmentChoice,
  type AdjustmentKind,
} from './adjustment-choices';
import { AdjustmentDrag } from './adjustment-drag';
import { failureNotice, type AdjustmentRemedy } from './adjustment-notice';
import { AdjustmentSession } from './adjustment-session';
import { adjustmentCount } from './adjustment-summary';
import { adjustmentLabel, hoursToCompleteText } from './adjustment-text';
import { slotTitle } from './open-places';

const TABS: { kind: AdjustmentKind; label: string }[] = [
  { kind: 'give', label: 'Donner' },
  { kind: 'swap', label: 'Échanger' },
  { kind: 'move', label: 'Déplacer' },
];
const ACTION_LABELS: Record<AdjustmentKind, string> = {
  give: 'Donner',
  swap: 'Échanger',
  move: 'Déplacer',
  fill: 'Affecter',
};

/**
 * Panneau « Ajuster à la main » (US-072, maquette validée le 26 décembre 2026). Il propose des
 * ajustements et affiche ce que le moteur en dit ; il ne juge aucune règle.
 */
@Component({
  selector: 'tr-adjustment-panel',
  templateUrl: './adjustment-panel.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[class.is-choosing]': 'choosing() !== undefined',
    '(keydown.escape)': '$event.stopPropagation(); back()',
  },
})
export class AdjustmentPanel {
  /** Vrai si le scénario enregistré diffère de celui du calcul : il faut recalculer d'abord. */
  readonly outdated = input.required<boolean>();
  readonly closed = output<void>();
  /** Ce que la page doit rouvrir : la semaine, ou le scénario. */
  readonly remedyRequested = output<AdjustmentRemedy>();

  protected readonly session = inject(AdjustmentSession);
  protected readonly drag = inject(AdjustmentDrag);
  protected readonly adjustments = inject(AdjustmentState);
  private readonly injector = inject(Injector);
  private readonly title = viewChild.required<ElementRef<HTMLElement>>('title');

  protected readonly tabs = TABS;
  protected readonly actionLabel = computed(() => ACTION_LABELS[this.session.kind()]);
  protected readonly failure = computed(() => {
    const facts = this.session.facts();
    const failure = this.outdated()
      ? { kind: 'scenario-changed' as const }
      : this.adjustments.failure();
    return failure && facts ? failureNotice(failure, facts) : undefined;
  });
  /** Un refus laisse choisir quelqu'un d'autre ; toute autre erreur se règle d'abord. */
  protected readonly isBlocked = computed(() => this.failure()?.remedy !== undefined);
  /** Le créneau choisi et, pour une affectation, qui le tient. */
  protected readonly choosing = computed(() => {
    const target = this.session.target();
    const facts = this.session.facts();
    const planned = facts?.shifts.find(({ shift }) => shift.id === target?.shiftId);
    if (target === undefined || facts === undefined || planned === undefined) return undefined;
    const slot = `${slotTitle(planned)} · ${planned.positionName}`;
    if (target.employeeId === undefined) {
      return { heading: slot, context: 'Place à pourvoir', detail: planned.hours, isHeld: false };
    }
    const { employeeId } = target;
    const contract = facts.contractOf(employeeId);
    const range = contract && contractRange(contract.weeklyMinutesMin, contract.weeklyMinutesMax);
    const hours = durationLabel(plannedMinutesOf(employeeId, facts));
    return {
      heading: facts.nameOf(employeeId),
      context: `${slot} · ${planned.hours}`,
      detail: `${hours} cette semaine · contrat ${range ?? 'inconnu'}`,
      isHeld: true,
    };
  });
  /** `Yanis Morel passerait à 21 h. Son contrat en demande 28 h au minimum.` */
  protected readonly hoursWarning = computed(() => {
    const facts = this.session.facts();
    const violation = this.session.verdicts()?.hoursToComplete;
    if (this.session.kind() !== 'give' || !facts || !violation?.measure) return undefined;
    const { measuredMinutes, limitMinutes } = violation.measure;
    return `${facts.nameOf(violation.employeeId)} passerait à ${durationLabel(measuredMinutes)}. Son contrat en demande ${durationLabel(limitMinutes)} au minimum.`;
  });
  protected readonly history = computed(() => {
    const facts = this.session.facts();
    const draft = this.session.draft();
    if (facts === undefined || draft === undefined) return undefined;
    return {
      title: adjustmentCount(draft.adjustments.length),
      lines: draft.adjustments.map((adjustment) => adjustmentLabel(adjustment, facts)),
      toComplete: draft.violations.map((violation) => hoursToCompleteText(violation, facts)),
      canUndo: draft.canUndo,
      canRedo: draft.canRedo,
    };
  });

  constructor() {
    afterNextRender(() => this.focusTitle());
    // Pont vers le focus : chaque case choisie dans la grille mène au panneau.
    effect(() => {
      if (this.session.target() !== undefined) untracked(() => this.focusTitle());
    });
  }

  protected async apply(choice: AdjustmentChoice): Promise<void> {
    await this.session.apply(choice.adjustment);
    this.focusTitle();
  }

  protected async remove(): Promise<void> {
    const target = this.session.target();
    if (target === undefined) return;
    await this.session.apply(removalOf(target));
    this.focusTitle();
  }

  /** Un bouton qui se désactive perd le focus : le titre le reprend. */
  protected async revise(revision: DraftRevision): Promise<void> {
    await this.session.revise(revision);
    this.focusTitle();
  }

  protected async solve(remedy: AdjustmentRemedy): Promise<void> {
    if (remedy !== 'reload-draft') {
      this.remedyRequested.emit(remedy);
      return;
    }
    await this.session.retry();
    this.focusTitle();
  }

  protected back(): void {
    if (this.session.target() === undefined) return;
    const trigger = this.session.back();
    afterNextRender(() => trigger?.focus(), { injector: this.injector });
  }

  private focusTitle(): void {
    this.title().nativeElement.focus({ preventScroll: true });
  }
}
