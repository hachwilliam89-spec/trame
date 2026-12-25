import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { DemoVisit } from '@trame/web/auth/data-access';

/** Les mentions légales (US-093), ouvertes à tous : avec un compte, en démonstration ou sans rien. */
@Component({
  selector: 'tr-legal-page',
  imports: [RouterLink],
  templateUrl: './legal-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LegalPage {
  private readonly demo = inject(DemoVisit);
  private readonly title = viewChild.required<ElementRef<HTMLElement>>('title');
  /** L'adresse `/` mène un visiteur à son planning : le lien l'annonce. */
  protected readonly returnLabel = computed(() =>
    this.demo.session() === undefined ? 'Retour à l’accueil' : 'Retour à la démonstration',
  );

  constructor() {
    // Le lien suivi est en bas de page : sans cela, la lecture commencerait par la fin.
    afterNextRender(() => this.title().nativeElement.focus());
  }
}
