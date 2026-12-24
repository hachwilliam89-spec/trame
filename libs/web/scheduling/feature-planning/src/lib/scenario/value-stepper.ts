import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import type { StepperRow } from './scenario-view';

export interface ValueChange {
  key: string;
  value: number;
}

/**
 * Une valeur du scénario et ses boutons − et +. Un bouton à sa borne reste focalisable
 * (`aria-disabled`) : `disabled` ferait perdre sa place à l'utilisateur au clavier.
 */
@Component({
  selector: 'tr-value-stepper',
  templateUrl: './value-stepper.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ValueStepper {
  readonly row = input.required<StepperRow>();
  readonly locked = input(false);
  readonly decreaseLabel = input.required<string>();
  readonly increaseLabel = input.required<string>();
  readonly changed = output<ValueChange>();

  protected canMove(direction: -1 | 1): boolean {
    if (this.locked()) return false;
    const { value, minimum, maximum } = this.row();
    return direction === 1 ? value < maximum : value > minimum;
  }

  protected move(direction: -1 | 1): void {
    if (!this.canMove(direction)) return;
    const { key, value, minimum, maximum, step } = this.row();
    const next = Math.min(maximum, Math.max(minimum, value + direction * step));
    this.changed.emit({ key, value: next });
  }
}
