import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  viewChild,
} from '@angular/core';
import { GuideProgress } from './guide-progress';
import { GuideSituation } from './guide-situation';

/** Bouton « Guide », en haut du planning : il rouvre le guide à tout moment. */
@Component({
  selector: 'tr-guide-button',
  template: `
    @if (isShown()) {
      <button #button type="button" (click)="progress.open()">
        <span class="guide-mark" aria-hidden="true">?</span>Guide
      </button>
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GuideButton {
  protected readonly progress = inject(GuideProgress);
  private readonly situation = inject(GuideSituation);
  private readonly button = viewChild<ElementRef<HTMLButtonElement>>('button');

  protected readonly isShown = computed(() => {
    const { page } = this.situation.location();
    return page === 'planning' || page === 'other-week';
  });

  /** Faux quand la page affichée n'a pas ce bouton. */
  focus(): boolean {
    const button = this.button()?.nativeElement;
    button?.focus();
    return button !== undefined;
  }
}
