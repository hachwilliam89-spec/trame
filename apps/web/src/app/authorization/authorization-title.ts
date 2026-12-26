import { afterNextRender, Directive, ElementRef, inject } from '@angular/core';

/** Chaque étape remplace la précédente : la lecture reprend à son titre, au clavier comme à la voix. */
@Directive({ selector: 'h1[trAuthorizationTitle]', host: { tabindex: '-1' } })
export class AuthorizationTitle {
  constructor() {
    const title = inject<ElementRef<HTMLElement>>(ElementRef);
    afterNextRender(() => title.nativeElement.focus());
  }
}
