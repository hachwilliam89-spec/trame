import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { DemoNotice } from '../demo/demo-notice';
import { ThemePreference } from '../theme/theme-preference';

/**
 * Accueil d'un visiteur sans compte.
 * Il dit le but de Trame, l'état réel de chaque partie et mène à la démonstration, si elle est
 * ouverte, ou à la connexion. L'aperçu du
 * planning est une maquette annoncée comme telle : aucun résultat n'y est présenté comme calculé.
 */
@Component({
  selector: 'tr-landing-page',
  imports: [RouterLink],
  templateUrl: './landing-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LandingPage {
  /** La session a expiré : l'accueil invite à se reconnecter pour retrouver le calcul. */
  readonly sessionExpired = input(false);
  /** Le fournisseur d'identité ne répond pas : le bouton de connexion laisse place à l'alerte. */
  readonly connectionUnavailable = input(false);
  /** La démonstration publique est ouverte sur cet environnement (US-021). */
  readonly isDemoOpen = input(false);
  /** Fin de la démonstration à reprendre ; vide s'il faut en ouvrir une nouvelle. */
  readonly waitingDemoEnd = input<string>();
  readonly isEnteringDemo = input(false);
  /** Entrée refusée, ou démonstration terminée. */
  readonly demoNotice = input<DemoNotice>();
  readonly demoRequested = output();
  readonly loginRequested = output();
  protected readonly demoLabel = computed(() =>
    this.waitingDemoEnd() === undefined ? 'Essayer la démo' : 'Reprendre ma démo',
  );
  /** Le symbole du hero suit le thème choisi, pas seulement celui du système. */
  protected readonly theme = inject(ThemePreference).theme;

  protected requestDemo(): void {
    this.demoRequested.emit();
  }

  protected requestLogin(): void {
    this.loginRequested.emit();
  }
}
