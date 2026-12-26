import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { PageLoader } from '../space/page-loader';
import { AuthorizationTitle } from './authorization-title';

export type ClosingReason = 'refused' | 'expired' | 'unavailable';

const EXPLANATIONS: Record<ClosingReason, { title: string; text: string }> = {
  refused: {
    title: 'Cette demande n’est pas acceptée',
    text: 'Trame ne reconnaît pas l’application, ou l’adresse vers laquelle elle veut vous renvoyer. Rien n’a été partagé.',
  },
  expired: {
    title: 'Cette demande a expiré',
    text: 'Rien n’a été partagé. Retournez dans Claude et choisissez de nouveau « Connecter ».',
  },
  unavailable: {
    title: 'La demande n’a pas pu être lue',
    text: 'Rien n’a été partagé. Attendez quelques minutes, puis relancez la connexion dans Claude.',
  },
};

/** Une demande sans suite : le visiteur ne peut plus que revenir à l'accueil. */
@Component({
  selector: 'tr-closed-authorization',
  imports: [AuthorizationTitle],
  template: `
    <h1 trAuthorizationTitle>{{ explanation().title }}</h1>
    <p>{{ explanation().text }}</p>
    <div class="authorization-actions">
      <button type="button" class="action" (click)="openHome()">Aller à l’accueil de Trame</button>
    </div>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ClosedAuthorization {
  readonly reason = input.required<ClosingReason>();
  protected readonly explanation = computed(() => EXPLANATIONS[this.reason()]);
  private readonly pages = inject(PageLoader);

  /** Un vrai chargement : l'accueil rouvre alors le dernier espace de ce navigateur. */
  protected openHome(): void {
    this.pages.open('/');
  }
}
