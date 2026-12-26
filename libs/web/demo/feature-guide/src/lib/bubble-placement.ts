export interface Size {
  width: number;
  height: number;
}

export interface Box extends Size {
  left: number;
  top: number;
}

/** Le côté de la bulle qui porte la flèche, et sa distance depuis le début de ce côté. */
export interface BubbleArrow {
  side: 'top' | 'bottom' | 'right';
  offset: number;
}

export interface BubblePlace {
  left: number;
  top: number;
  arrow: BubbleArrow;
}

/** `below-end` : dessous, alignée sur le bord droit de l'élément. */
export type BubbleSide = 'below' | 'below-end' | 'left';

/** Entre la bulle et l'élément montré : la flèche et l'anneau tiennent dans cet espace. */
const GAP = 20;
const SCREEN_MARGIN = 12;
/** La flèche ne sort pas des coins de la bulle. */
const ARROW_MARGIN = 20;
const END_ARROW_MARGIN = 60;

/** La place d'une bulle à côté de l'élément qu'elle montre, sans jamais le recouvrir. */
export function placeBubble(
  target: Box,
  bubble: Size,
  screen: Size,
  preferredSide: BubbleSide,
): BubblePlace {
  const roomOnTheLeft = target.left - GAP - SCREEN_MARGIN;
  if (preferredSide === 'left' && roomOnTheLeft >= bubble.width) {
    return placeOnTheLeft(target, bubble, screen);
  }
  const isAtTheEnd = preferredSide === 'below-end';
  const targetRight = target.left + target.width;
  const middle = target.left + target.width / 2;
  const wantedLeft = isAtTheEnd ? targetRight - bubble.width : middle - bubble.width / 2;
  const rightmostLeft = screen.width - bubble.width - SCREEN_MARGIN;
  const left = clamp(wantedLeft, SCREEN_MARGIN, rightmostLeft);
  const shownPoint = isAtTheEnd ? targetRight - END_ARROW_MARGIN : middle;
  const offset = clamp(shownPoint - left, ARROW_MARGIN, bubble.width - ARROW_MARGIN);
  const topBelow = target.top + target.height + GAP;
  const topAbove = target.top - GAP - bubble.height;
  const overflowsBelow = topBelow + bubble.height > screen.height;
  if (overflowsBelow && topAbove >= 0) {
    return { left, top: topAbove, arrow: { side: 'bottom', offset } };
  }
  return { left, top: topBelow, arrow: { side: 'top', offset } };
}

/** Sur téléphone : le bord de l'écran où la bulle cache le moins l'élément montré. */
export function dockOf(target: Box, bubble: Size, screen: Size): 'top' | 'bottom' {
  const targetBottom = target.top + target.height;
  const hiddenByBottomDock = targetBottom - (screen.height - bubble.height);
  const hiddenByTopDock = bubble.height - target.top;
  return hiddenByBottomDock > 0 && hiddenByTopDock < hiddenByBottomDock ? 'top' : 'bottom';
}

function placeOnTheLeft(target: Box, bubble: Size, screen: Size): BubblePlace {
  const middle = target.top + target.height / 2;
  const lowestTop = screen.height - bubble.height - SCREEN_MARGIN;
  const top = clamp(middle - bubble.height / 2, SCREEN_MARGIN, lowestTop);
  const offset = clamp(middle - top, ARROW_MARGIN, bubble.height - ARROW_MARGIN);
  return { left: target.left - GAP - bubble.width, top, arrow: { side: 'right', offset } };
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(value, maximum));
}
