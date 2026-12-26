import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { DemoVisit, retryLabel } from '@trame/web/auth/data-access';
import { AssistantAuthorization } from '@trame/web/demo/data-access';
import { demoEndLabel } from '../demo/demo-end';
import { entryNotice } from '../demo/demo-notice';
import { PageLoader } from '../space/page-loader';
import { AuthorizationTitle } from './authorization-title';
import { ClosedAuthorization } from './closed-authorization';

/** « Autoriser Claude à lire ma démo ? » : le visiteur voit qui demande et quoi, puis décide. */
@Component({
  selector: 'tr-authorization-page',
  imports: [AuthorizationTitle, ClosedAuthorization],
  templateUrl: './authorization-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AuthorizationPage {
  private readonly authorization = inject(AssistantAuthorization);
  private readonly demo = inject(DemoVisit);
  private readonly pages = inject(PageLoader);
  private readonly authorizationId =
    inject(ActivatedRoute).snapshot.paramMap.get('authorizationId') ?? '';

  protected readonly step = this.authorization.step;
  protected readonly demoEnd = computed(() => {
    const session = this.demo.waiting();
    return session === undefined ? undefined : demoEndLabel(session);
  });
  protected readonly isOpeningDemo = computed(() => this.demo.busy() === 'entering');
  protected readonly demoNotice = computed(() => {
    const failure = this.demo.failure();
    return failure === undefined ? undefined : entryNotice(failure);
  });
  protected readonly retryLabel = retryLabel;

  constructor() {
    this.read();
  }

  protected read(): void {
    void this.authorization.open(this.authorizationId);
  }

  protected async openDemo(): Promise<void> {
    const session = await this.demo.prepare();
    if (session !== undefined) await this.demo.lookUp();
  }

  protected async approve(): Promise<void> {
    this.leaveFor(await this.authorization.approve());
  }

  protected async refuse(): Promise<void> {
    this.leaveFor(await this.authorization.refuse());
  }

  private leaveFor(returnUrl: string | undefined): void {
    if (returnUrl !== undefined) this.pages.open(returnUrl);
  }
}
