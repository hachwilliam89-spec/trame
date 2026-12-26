import { DestroyRef, DOCUMENT, inject, signal, type Signal } from '@angular/core';

/** Vrai tant que la page est visible : une page en arrière-plan n'a rien à redemander. */
export function followedVisibility(): Signal<boolean> {
  const document = inject(DOCUMENT);
  const isVisible = signal(document.visibilityState !== 'hidden');
  const update = () => isVisible.set(document.visibilityState !== 'hidden');
  document.addEventListener('visibilitychange', update);
  inject(DestroyRef).onDestroy(() => document.removeEventListener('visibilitychange', update));
  return isVisible.asReadonly();
}
