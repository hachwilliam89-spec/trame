import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  linkedSignal,
  output,
} from '@angular/core';
import { sameHours, type SlotHours } from '@trame/web/scheduling/data-access';
import { effectiveLabel, hoursLabel, slotError } from './slot-view';

/** Les horaires d'un créneau : quatre champs, enregistrés ensemble (US-094). */
@Component({
  selector: 'tr-slot-editor',
  templateUrl: './slot-editor.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SlotEditor {
  readonly label = input.required<string>();
  readonly hours = input.required<SlotHours>();
  /** Les horaires du planning affiché, s'ils sont différents. */
  readonly before = input.required<SlotHours | undefined>();
  readonly locked = input.required<boolean>();
  readonly saving = input.required<boolean>();
  readonly submitted = output<SlotHours>();

  /** Une relecture qui rend les mêmes horaires ne doit pas effacer la saisie en cours. */
  private readonly saved = computed(() => this.hours(), { equal: sameHours });
  /** Les valeurs de départ des champs ; une nouvelle clé les recrée. */
  protected readonly initial = computed(() => ({
    key: hoursLabel(this.saved()),
    hours: this.saved(),
  }));
  protected readonly draft = linkedSignal(() => this.saved());
  protected readonly error = computed(() => slotError(this.draft()));
  protected readonly effective = computed(() => effectiveLabel(this.draft()));
  protected readonly beforeLabel = computed(() => {
    const before = this.before();
    return before === undefined ? '' : `avant : ${hoursLabel(before)}`;
  });
  protected readonly canSubmit = computed(() => {
    const isValidChange = this.error() === undefined && !sameHours(this.draft(), this.saved());
    return isValidChange && !this.saving() && !this.locked();
  });

  protected edit(changes: Partial<SlotHours>): void {
    this.draft.update((draft) => ({ ...draft, ...changes }));
  }

  protected submit(): void {
    if (this.canSubmit()) this.submitted.emit(this.draft());
  }
}
