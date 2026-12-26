import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { ClosedAuthorization, type ClosingReason } from './closed-authorization';

/** Demande que l'API a refusée avant toute décision : sa page n'a rien à lire. */
@Component({
  selector: 'tr-closed-authorization-page',
  imports: [ClosedAuthorization],
  template: `<section class="authorization">
    <tr-closed-authorization [reason]="reason" />
  </section>`,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ClosedAuthorizationPage {
  protected readonly reason = inject(ActivatedRoute).snapshot.data['reason'] as ClosingReason;
}
