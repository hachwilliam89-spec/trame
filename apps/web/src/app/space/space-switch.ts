import { inject, Injectable, signal } from '@angular/core';
import { Router } from '@angular/router';
import { DemoVisit, LastSpace, WebSession } from '@trame/web/auth/data-access';
import { demoPlanningQuery } from '../demo/demo-address';
import { PageLoader } from './page-loader';

/** Mène une personne qui a un compte de son espace à la démonstration, et inversement. */
@Injectable({ providedIn: 'root' })
export class SpaceSwitch {
  private readonly session = inject(WebSession);
  private readonly demo = inject(DemoVisit);
  private readonly lastSpace = inject(LastSpace);
  private readonly router = inject(Router);
  private readonly pageLoader = inject(PageLoader);
  private readonly hasAccountState = signal(this.lastSpace.read() === 'demo-compte');

  /** Vrai si la démonstration ouverte l'a été depuis un compte. */
  readonly hasAccountInDemo = this.hasAccountState.asReadonly();

  /** L'accueil ouvre la démonstration sans compte. */
  rememberVisitor(): void {
    this.lastSpace.remember('demo');
    this.hasAccountState.set(false);
  }

  /** La page est rechargée : le jeton et les données du compte ne suivent pas dans la démo. */
  async openDemo(): Promise<void> {
    const session = await this.demo.prepare();
    if (session === undefined) return;
    this.lastSpace.remember('demo-compte');
    const address = this.router.createUrlTree(['/planning'], {
      queryParams: demoPlanningQuery(session),
    });
    this.pageLoader.open(this.router.serializeUrl(address));
  }

  /** Une sortie interrompue ne doit pas fermer le compte qui se connecte maintenant. */
  forgetPendingLogout(): void {
    if (this.lastSpace.read() === 'sortie') this.lastSpace.remember('accueil');
  }

  /**
   * La démonstration n'a pas les jetons du compte : la page les redemande à Keycloak, puis
   * `openLastSpace` ferme la session. Faux si Keycloak ne répond pas.
   */
  async logoutFromDemo(): Promise<boolean> {
    this.lastSpace.remember('sortie');
    if (await this.session.reconnect()) return true;
    this.lastSpace.remember('demo-compte');
    return false;
  }
}
