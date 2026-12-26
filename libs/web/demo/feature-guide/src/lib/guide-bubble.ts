import {
  afterEveryRender,
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  DOCUMENT,
  ElementRef,
  inject,
  input,
  output,
  untracked,
  viewChild,
} from '@angular/core';
import { type BubbleAction, type BubbleContent, type Guess, STEP_COUNT } from './guide-messages';
import { BubblePositioner } from './bubble-positioner';

/** Une bulle : son texte, ses boutons, et sa place à côté de l'élément qu'elle montre. */
@Component({
  selector: 'tr-guide-bubble',
  templateUrl: './guide-bubble.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(document:keydown.escape)': 'closeFromKeyboard($event)' },
})
export class GuideBubble {
  readonly content = input.required<BubbleContent>();
  readonly guess = input<Guess>();
  /** Vrai quand le visiteur vient de demander le guide : la lecture y passe aussitôt. */
  readonly takesFocus = input(false);
  readonly acted = output<BubbleAction['kind']>();
  readonly guessed = output<Guess>();
  readonly closed = output<void>();

  protected readonly steps = Array.from({ length: STEP_COUNT }, (_, index) => index + 1);
  private readonly title = viewChild.required<ElementRef<HTMLElement>>('title');
  private readonly document = inject(DOCUMENT);
  private readonly positioner = new BubblePositioner(
    inject<ElementRef<HTMLElement>>(ElementRef).nativeElement,
    this.document,
  );
  private shownTitle?: string;

  constructor() {
    afterRenderEffect(() => {
      const content = this.content();
      untracked(() => this.show(content));
    });
    // La page bouge sous la bulle : un rendu, un défilement ou un redimensionnement la replace.
    afterEveryRender(() => this.positioner.place());
    const follow = () => this.positioner.place();
    const window = this.document.defaultView;
    window?.addEventListener('scroll', follow, { capture: true, passive: true });
    window?.addEventListener('resize', follow);
    inject(DestroyRef).onDestroy(() => {
      window?.removeEventListener('scroll', follow, { capture: true });
      window?.removeEventListener('resize', follow);
      this.positioner.release();
    });
  }

  /** Échap ferme le guide, sauf depuis un champ ou une fenêtre qui s'en sert déjà. */
  protected closeFromKeyboard(event: Event): void {
    const focused = event.target as Element | null;
    const isInDialog = this.document.querySelector('dialog[open]') !== null;
    const isInPage = focused?.closest('main') !== null && focused?.id !== 'main';
    const isOnTarget = focused?.closest('[data-guide]') !== null;
    if (isInDialog || (isInPage && !isOnTarget)) return;
    this.closed.emit();
  }

  private show(content: BubbleContent): void {
    this.positioner.follow(content.target, content.side);
    // Une réponse au pronostic change le contenu, pas l'étape.
    if (content.title === this.shownTitle) return;
    // À l'arrivée sur le planning, l'accueil du guide laisse la lecture commencer par la page.
    const isDiscreet = content.stepNumber === undefined && !this.takesFocus();
    this.shownTitle = content.title;
    this.positioner.reveal();
    if (!isDiscreet) this.moveFocus(content);
  }

  /** Le focus était dans la bulle, ou perdu : il passe au geste attendu, sinon au titre. */
  private moveFocus(content: BubbleContent): void {
    const focused = this.document.activeElement;
    const isFocusLost = focused === null || focused === this.document.body;
    const isInBubble = focused !== null && focused.closest('tr-guide-bubble') !== null;
    if (!isFocusLost && !isInBubble && !this.takesFocus()) return;
    const hasFocusedTarget = content.instruction !== undefined && this.positioner.focusTarget();
    if (!hasFocusedTarget) this.title().nativeElement.focus({ preventScroll: true });
  }
}
