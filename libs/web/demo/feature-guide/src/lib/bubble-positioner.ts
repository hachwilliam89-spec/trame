import { type Box, type BubbleSide, dockOf, placeBubble, type Size } from './bubble-placement';
import type { GuideTarget } from './guide-messages';

/** Sous cette largeur, la bulle occupe un bord de l'écran (`demo-guide.css`). */
const PHONE = '(max-width: 650px)';
const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';

/**
 * Place une bulle à côté de l'élément qu'elle montre et l'entoure (attribut `data-guide-active`).
 * Les positions passent par l'API CSS : la CSP refuse les attributs `style`.
 */
export class BubblePositioner {
  private targetName?: GuideTarget;
  private side: BubbleSide = 'below';
  private target?: HTMLElement;

  constructor(
    private readonly bubble: HTMLElement,
    private readonly document: Document,
  ) {}

  follow(targetName: GuideTarget | undefined, side: BubbleSide): void {
    this.targetName = targetName;
    this.side = side;
    this.place();
  }

  /** Amène l'élément montré à l'écran, hors de la bulle. */
  reveal(): void {
    // La page peut donner le focus à un titre au même rendu, ce qui la fait défiler : on passe après.
    this.document.defaultView?.requestAnimationFrame(() => this.scrollToTarget());
  }

  /** Faux quand l'élément montré n'est pas une commande utilisable. */
  focusTarget(): boolean {
    if (!(this.target instanceof HTMLButtonElement) || this.target.disabled) return false;
    this.target.focus({ preventScroll: true });
    return true;
  }

  place(): void {
    this.attach();
    const { bubble, target } = this;
    const { style, dataset } = bubble;
    const screen = this.screen();
    if (target === undefined || screen === undefined) {
      clearPlace(bubble);
      return;
    }
    const box = boxOf(target);
    if (this.matches(PHONE)) {
      clearPlace(bubble);
      dataset['dock'] = dockOf(box, sizeOf(bubble), screen);
      return;
    }
    const { left, top, arrow } = placeBubble(box, sizeOf(bubble), screen, this.side);
    delete dataset['dock'];
    dataset['arrow'] = arrow.side;
    style.left = `${left}px`;
    style.top = `${top}px`;
    style.setProperty('--guide-arrow-offset', `${arrow.offset}px`);
  }

  release(): void {
    this.target?.removeAttribute('data-guide-active');
    this.target = undefined;
  }

  private scrollToTarget(): void {
    const { target, bubble } = this;
    const screen = this.screen();
    if (target === undefined || screen === undefined) return;
    if (!this.matches(PHONE)) {
      const behavior = this.matches(REDUCED_MOTION) ? 'auto' : 'smooth';
      target.scrollIntoView({ block: 'nearest', behavior });
      return;
    }
    target.scrollIntoView({ block: 'center' });
    // La bulle occupe le bas de l'écran : l'élément va au milieu de ce qui reste au-dessus.
    const { top, height } = boxOf(target);
    const freeMiddle = (screen.height - bubble.offsetHeight) / 2;
    this.document.defaultView?.scrollBy({ top: top + height / 2 - freeMiddle });
  }

  /** Angular peut recréer l'élément montré : il est retrouvé à chaque placement. */
  private attach(): void {
    const found =
      this.targetName === undefined
        ? null
        : this.document.querySelector<HTMLElement>(`[data-guide="${this.targetName}"]`);
    const isVisible = found !== null && found.getClientRects().length > 0;
    const target = isVisible ? found : undefined;
    if (target === this.target) return;
    this.release();
    this.target = target;
    target?.setAttribute('data-guide-active', '');
  }

  private screen(): Size | undefined {
    const root = this.document.documentElement;
    const window = this.document.defaultView;
    if (window === null) return undefined;
    return { width: root.clientWidth, height: window.innerHeight };
  }

  private matches(query: string): boolean {
    const window = this.document.defaultView;
    return typeof window?.matchMedia === 'function' && window.matchMedia(query).matches;
  }
}

function clearPlace({ style, dataset }: HTMLElement): void {
  delete dataset['dock'];
  delete dataset['arrow'];
  style.removeProperty('left');
  style.removeProperty('top');
}

function boxOf(element: HTMLElement): Box {
  const { left, top, width, height } = element.getBoundingClientRect();
  return { left, top, width, height };
}

function sizeOf(element: HTMLElement): Size {
  return { width: element.offsetWidth, height: element.offsetHeight };
}
