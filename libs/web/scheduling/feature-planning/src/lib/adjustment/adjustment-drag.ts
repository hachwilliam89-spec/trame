import { computed, inject, Injectable, signal } from '@angular/core';
import type { ScheduleAdjustmentV1 } from '@trame/shared/contracts/scheduling';
import {
  AdjustmentState,
  currentModifications,
  PlanningState,
  ScenarioState,
} from '@trame/web/scheduling/data-access';
import { followedMedia } from '../followed-media';
import { possibleAdjustments, removalOf, type AdjustmentTarget } from './adjustment-choices';
import { AdjustmentSession } from './adjustment-session';
import { refusalReason, shortRefusal } from './adjustment-text';
import { slotTitle } from './open-places';

/** Au toucher, faire glisser gênerait le défilement : le panneau propose les mêmes gestes. */
const PRECISE_POINTER = '(hover: hover) and (pointer: fine)';

/** Où une affectation est déposée : chez un salarié, sur une place à pourvoir, ou nulle part. */
export interface DropDestination {
  date: string;
  /** Sans salarié : la ligne des places à pourvoir. */
  employeeId?: string;
  /** La place à pourvoir visée. */
  shiftId?: string;
}

/** Ce que le moteur répondrait à un dépôt chez cette personne. */
export interface DropVerdict {
  isPossible: boolean;
  /** `Possible`, `Repos trop court` : la case n'a pas la place d'en dire plus. */
  label: string;
  /** `Yanis Morel : refusé`. */
  title: string;
  detail: string;
}

/** Les cases du jour où l'affectation peut être déposée. */
export interface DropZone {
  date: string;
  hoveredId: string | undefined;
  verdicts: ReadonlyMap<string, DropVerdict>;
}

/**
 * Le geste de glisser-déposer (US-072). Il propose les mêmes ajustements que le panneau : le moteur
 * les juge au départ du geste, puis de nouveau à l'enregistrement.
 */
@Injectable()
export class AdjustmentDrag {
  private readonly session = inject(AdjustmentSession);
  private readonly adjustments = inject(AdjustmentState);
  private readonly planning = inject(PlanningState);
  private readonly scenario = inject(ScenarioState);
  private readonly hasPrecisePointer = followedMedia(PRECISE_POINTER);
  private readonly draggedState = signal<AdjustmentTarget | undefined>(undefined);
  private readonly hoveredId = signal<string | undefined>(undefined);

  readonly dragged = this.draggedState.asReadonly();
  /** Un scénario modifié demande d'abord de recalculer : aucun ajustement ne serait accepté. */
  readonly isEnabled = computed(
    () =>
      this.hasPrecisePointer() &&
      this.session.isOpen() &&
      !this.adjustments.saving() &&
      currentModifications(this.planning.latestSchedule(), this.scenario).length === 0,
  );

  private readonly planned = computed(() => {
    const shiftId = this.dragged()?.shiftId;
    return this.session.facts()?.shifts.find(({ shift }) => shift.id === shiftId);
  });
  /** Donner l'affectation, ou affecter la place, à chacun des autres salariés. */
  private readonly choices = computed(() => {
    const dragged = this.dragged();
    const facts = this.session.facts();
    if (dragged === undefined || facts === undefined) return [];
    const kind = dragged.employeeId === undefined ? 'fill' : 'give';
    return possibleAdjustments(kind, dragged, facts);
  });
  readonly zone = computed<DropZone | undefined>(() => {
    const planned = this.planned();
    const facts = this.session.facts();
    if (planned === undefined || facts === undefined) return undefined;
    const checks = this.adjustments.checks() ?? [];
    const verdicts = new Map<string, DropVerdict>();
    this.choices().forEach(({ adjustment, name, detail }, index) => {
      const check = checks[index];
      const employeeId = receiverOf(adjustment);
      if (check === undefined || employeeId === undefined) return;
      const isPossible = check.accepted;
      verdicts.set(employeeId, {
        isPossible,
        label: isPossible ? 'Possible' : shortRefusal(check),
        title: `${name} : ${isPossible ? 'possible' : 'refusé'}`,
        detail: isPossible ? detail : `${refusalReason(check, facts)}.`,
      });
    });
    return { date: planned.day.date, hoveredId: this.hoveredId(), verdicts };
  });
  /** Ce que le panneau dit pendant le geste. */
  readonly summary = computed(() => {
    const dragged = this.dragged();
    const planned = this.planned();
    const facts = this.session.facts();
    if (dragged === undefined || planned === undefined || facts === undefined) return undefined;
    const { employeeId } = dragged;
    return {
      context: `${slotTitle(planned)} · ${planned.positionName}`,
      heading: employeeId === undefined ? 'Place à pourvoir' : facts.nameOf(employeeId),
      verdict: this.zone()?.verdicts.get(this.hoveredId() ?? ''),
    };
  });

  async start(target: AdjustmentTarget): Promise<void> {
    this.session.startOver();
    this.hoveredId.set(undefined);
    this.draggedState.set(target);
    await this.adjustments.check(this.choices().map(({ adjustment }) => adjustment));
  }

  hover({ date, employeeId }: DropDestination): void {
    this.hoveredId.set(date === this.zone()?.date ? employeeId : undefined);
  }

  async drop(destination: DropDestination): Promise<void> {
    const adjustment = this.adjustmentFor(destination);
    this.end();
    if (adjustment !== undefined) await this.session.apply(adjustment);
  }

  /** Un geste terminé ou abandonné : la grille redevient celle du planning. */
  end(): void {
    if (this.dragged() === undefined) return;
    this.draggedState.set(undefined);
    this.hoveredId.set(undefined);
    this.adjustments.forgetChecks();
  }

  /** Aucun ajustement pour un dépôt sans effet : même personne, autre jour, même place. */
  private adjustmentFor(destination: DropDestination): ScheduleAdjustmentV1 | undefined {
    const dragged = this.dragged();
    if (dragged === undefined) return undefined;
    const { date, employeeId, shiftId } = destination;
    if (employeeId !== undefined) {
      if (date !== this.zone()?.date) return undefined;
      return this.choices().find(({ adjustment }) => receiverOf(adjustment) === employeeId)
        ?.adjustment;
    }
    if (dragged.employeeId === undefined) return undefined;
    if (shiftId === undefined || shiftId === dragged.shiftId) return removalOf(dragged);
    return this.moveTo(shiftId, dragged);
  }

  private moveTo(shiftId: string, dragged: AdjustmentTarget): ScheduleAdjustmentV1 | undefined {
    const facts = this.session.facts();
    if (facts === undefined) return undefined;
    return possibleAdjustments('move', dragged, facts)
      .map(({ adjustment }) => adjustment)
      .find(({ added }) => added.some((assignment) => assignment.shiftId === shiftId));
  }
}

function receiverOf({ added }: ScheduleAdjustmentV1): string | undefined {
  return added[0]?.employeeId;
}
