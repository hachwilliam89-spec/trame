import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  Injector,
  input,
  output,
  viewChild,
} from '@angular/core';
import type { AdjustmentRemedy } from '../adjustment/adjustment-notice';
import { ProposalSession } from './proposal-session';
import { proposalCountLabel } from './proposal-view';

/**
 * Panneau « Claude propose un changement » (#168, maquette validée le 26 décembre 2026). L'assistant
 * propose, le moteur vérifie ; seule la personne applique, depuis cet écran.
 */
@Component({
  selector: 'tr-proposal-panel',
  templateUrl: './proposal-panel.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[class.is-reviewing]': 'session.isReviewing()',
    '(keydown.escape)': '$event.stopPropagation(); hide()',
  },
})
export class ProposalPanel {
  /** Écran étroit : une barre en bas de la page, puis une feuille qui la recouvre. */
  readonly narrow = input.required<boolean>();
  /** Plus rien à montrer : la page reprend le focus. */
  readonly finished = output<void>();
  readonly remedyRequested = output<AdjustmentRemedy>();

  protected readonly session = inject(ProposalSession);
  private readonly injector = inject(Injector);
  private readonly title = viewChild.required<ElementRef<HTMLElement>>('title');
  private readonly reviewButton = viewChild<ElementRef<HTMLButtonElement>>('reviewButton');

  protected readonly isCompact = computed(() => this.narrow() && !this.session.isReviewing());
  protected readonly heading = computed(() => {
    if (this.session.applied()) return 'Changement appliqué';
    if (this.session.current()?.isOutdated) return 'Proposition dépassée';
    return proposalCountLabel(this.session.count());
  });

  protected review(): void {
    this.session.review();
    this.focusTitle();
  }

  protected hide(): void {
    if (!this.session.isReviewing()) return;
    this.session.stopReviewing();
    this.afterRender(() => this.reviewButton()?.nativeElement.focus());
  }

  protected next(): void {
    this.session.next();
  }

  protected async apply(): Promise<void> {
    await this.session.apply();
    this.moveFocus();
  }

  protected async dismiss(): Promise<void> {
    await this.session.dismiss();
    this.moveFocus();
  }

  protected async undo(): Promise<void> {
    await this.session.undo();
    this.moveFocus();
  }

  protected finish(): void {
    this.session.finish();
    this.moveFocus();
  }

  protected async solve(remedy: AdjustmentRemedy): Promise<void> {
    if (remedy !== 'reload-draft') {
      this.remedyRequested.emit(remedy);
      return;
    }
    await this.session.retry();
    this.moveFocus();
  }

  /** Le bouton pressé a pu disparaître : le titre reprend le focus, ou la page sans panneau. */
  private moveFocus(): void {
    if (this.session.isOffered()) this.focusTitle();
    else this.finished.emit();
  }

  private focusTitle(): void {
    this.afterRender(() => this.title().nativeElement.focus({ preventScroll: true }));
  }

  private afterRender(action: () => void): void {
    afterNextRender(action, { injector: this.injector });
  }
}
