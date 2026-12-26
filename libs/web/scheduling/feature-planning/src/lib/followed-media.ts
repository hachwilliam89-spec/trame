import { DestroyRef, inject, signal, type Signal } from '@angular/core';

/** Pont vers `matchMedia`, une API impérative : écouteur retiré à la destruction du composant. */
export function followedMedia(condition: string): Signal<boolean> {
  const matches = signal(false);
  if (typeof matchMedia !== 'function') return matches.asReadonly();
  const query = matchMedia(condition);
  matches.set(query.matches);
  const update = (event: MediaQueryListEvent) => matches.set(event.matches);
  query.addEventListener('change', update);
  inject(DestroyRef).onDestroy(() => query.removeEventListener('change', update));
  return matches.asReadonly();
}
