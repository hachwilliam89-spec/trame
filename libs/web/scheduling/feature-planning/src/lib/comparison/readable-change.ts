import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

/**
 * `11 h → 12 h`, lu « 11 h devient 12 h » : la flèche est cachée aux lecteurs d'écran, qui la
 * liraient « flèche droite » ou la tairaient.
 */
@Component({
  selector: 'tr-readable-change',
  template: `@for (part of parts(); track $index) {
    @if (!$first) {
      <span aria-hidden="true"> → </span><span class="visually-hidden"> devient </span>
    }
    {{ part }}
  }`,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ReadableChange {
  readonly text = input.required<string>();
  protected readonly parts = computed(() => this.text().split(' → '));
}
