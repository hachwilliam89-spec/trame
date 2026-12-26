import { computed, Directive, inject, input } from '@angular/core';
import { AdjustmentDrag, type DropDestination } from './adjustment-drag';
import type { AdjustmentTarget } from './adjustment-choices';

/** Une affectation, ou une place à pourvoir, que la souris peut faire glisser. */
@Directive({
  selector: '[trDragSource]',
  host: {
    '[attr.draggable]': 'drag.isEnabled() ? "true" : null',
    '[class.is-dragged]': 'isDragged()',
    '(dragstart)': 'start($event)',
    '(dragend)': 'drag.end()',
  },
})
export class DragSource {
  readonly target = input.required<AdjustmentTarget>({ alias: 'trDragSource' });
  protected readonly drag = inject(AdjustmentDrag);
  protected readonly isDragged = computed(() => {
    const dragged = this.drag.dragged();
    const { shiftId, employeeId } = this.target();
    return dragged?.shiftId === shiftId && dragged.employeeId === employeeId;
  });

  protected start(event: DragEvent): void {
    if (!this.drag.isEnabled()) return;
    // Firefox n'entame le geste que si des données l'accompagnent.
    event.dataTransfer?.setData('text/plain', this.target().shiftId);
    void this.drag.start(this.target());
  }
}

/** Une case qui reçoit l'affectation. La plus précise l'emporte : une place, puis sa case. */
@Directive({
  selector: '[trDropTarget]',
  host: {
    '(dragenter)': 'enter($event)',
    '(dragover)': 'allow($event)',
    '(drop)': 'receive($event)',
  },
})
export class DropTarget {
  readonly destination = input.required<DropDestination>({ alias: 'trDropTarget' });
  private readonly drag = inject(AdjustmentDrag);

  protected enter(event: Event): void {
    if (this.drag.dragged() === undefined) return;
    event.stopPropagation();
    event.preventDefault();
    this.drag.hover(this.destination());
  }

  /** Sans cela, le navigateur refuse tout dépôt. Un fichier glissé garde son comportement. */
  protected allow(event: Event): void {
    if (this.drag.dragged() !== undefined) event.preventDefault();
  }

  protected receive(event: Event): void {
    if (this.drag.dragged() === undefined) return;
    event.stopPropagation();
    event.preventDefault();
    void this.drag.drop(this.destination());
  }
}
