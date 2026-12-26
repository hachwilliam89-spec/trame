import { dockOf, placeBubble } from './bubble-placement';

const screen = { width: 1280, height: 860 };
const bubble = { width: 352, height: 260 };

describe('Place de la bulle', () => {
  it('se met sous l’élément montré, la flèche vers son milieu', () => {
    const target = { left: 600, top: 200, width: 100, height: 44 };

    const place = placeBubble(target, bubble, screen, 'below');

    expect(place).toEqual({ left: 474, top: 264, arrow: { side: 'top', offset: 176 } });
  });

  it('passe au-dessus quand la place manque en bas', () => {
    const target = { left: 600, top: 700, width: 100, height: 44 };

    expect(placeBubble(target, bubble, screen, 'below')).toMatchObject({
      top: 420,
      arrow: { side: 'bottom' },
    });
  });

  it('reste dans l’écran quand l’élément est au bord', () => {
    const target = { left: 1200, top: 200, width: 70, height: 44 };

    const place = placeBubble(target, bubble, screen, 'below');

    expect(place.left).toBe(916);
    expect(place.arrow).toEqual({ side: 'top', offset: 319 });
  });

  it('se met à gauche d’un bouton du panneau', () => {
    const target = { left: 860, top: 780, width: 380, height: 44 };

    const place = placeBubble(target, bubble, screen, 'left');

    expect(place.left).toBe(488);
    expect(place.top).toBe(588);
    expect(place.arrow).toEqual({ side: 'right', offset: 214 });
  });

  it('s’aligne à droite d’un titre large, pour laisser lire le chiffre qui le suit', () => {
    const target = { left: 100, top: 100, width: 800, height: 50 };

    const place = placeBubble(target, bubble, screen, 'below-end');

    expect(place).toEqual({ left: 548, top: 170, arrow: { side: 'top', offset: 292 } });
  });

  it('revient dessous quand la gauche est trop étroite', () => {
    const target = { left: 200, top: 100, width: 200, height: 44 };

    expect(placeBubble(target, bubble, screen, 'left').arrow.side).toBe('top');
  });
});

describe('Bulle sur téléphone', () => {
  const phone = { width: 360, height: 640 };
  const docked = { width: 360, height: 280 };

  it('se cale en bas quand le bouton reste visible au-dessus', () => {
    expect(dockOf({ left: 20, top: 200, width: 200, height: 44 }, docked, phone)).toBe('bottom');
  });

  it('se cale en haut quand elle cacherait un bouton du bas', () => {
    expect(dockOf({ left: 20, top: 560, width: 320, height: 44 }, docked, phone)).toBe('top');
  });
});
