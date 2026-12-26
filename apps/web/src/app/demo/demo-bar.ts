import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  output,
  viewChild,
} from '@angular/core';
import { Router } from '@angular/router';
import type { DemoSessionV1 } from '@trame/shared/contracts/demo';
import { DemoVisit } from '@trame/web/auth/data-access';
import { ScenarioImportDialog } from '@trame/web/demo/feature-import';
import { demoPlanningQuery } from './demo-address';
import { resetNotice } from './demo-notice';

const END_FORMAT = new Intl.DateTimeFormat('fr-FR', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  hour: '2-digit',
  minute: '2-digit',
});

/**
 * Bandeau du visiteur : données fictives, fin de la démonstration, import, retour au scénario
 * initial et connexion à un compte.
 */
@Component({
  selector: 'tr-demo-bar',
  imports: [ScenarioImportDialog],
  templateUrl: './demo-bar.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DemoBar {
  readonly session = input.required<DemoSessionV1>();
  /** Vide tant que la page d'identification peut s'ouvrir. */
  readonly loginError = input('');
  readonly loginRequested = output<void>();
  /** La fenêtre « Revenir au scénario initial ? » est fermée ; vrai si l'entrepôt est nouveau. */
  readonly resetAnswered = output<boolean>();

  private readonly visit = inject(DemoVisit);
  private readonly router = inject(Router);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  private hasReset = false;

  /** `vendredi 25 décembre à 13:31`, dans le fuseau du visiteur. */
  protected readonly endLabel = computed(() =>
    END_FORMAT.format(new Date(this.session().expiresAt)),
  );
  protected readonly isResetting = computed(() => this.visit.busy() === 'resetting');
  protected readonly notice = computed(() => {
    const failure = this.visit.failure();
    return failure === undefined ? undefined : resetNotice(failure);
  });

  ask(): void {
    this.hasReset = false;
    this.visit.forgetFailure();
    this.dialog().nativeElement.showModal();
  }

  protected close(): void {
    this.dialog().nativeElement.close();
  }

  /** Pendant la préparation, Échap ne ferme pas la fenêtre : la demande est déjà partie. */
  protected keepOpenWhileResetting(event: Event): void {
    if (this.isResetting()) event.preventDefault();
  }

  protected async reset(): Promise<void> {
    const session = await this.visit.reset();
    this.hasReset = session !== undefined;
    this.close();
    if (session !== undefined) await this.openPlanning(session);
  }

  protected reportAnswer(): void {
    this.resetAnswered.emit(this.hasReset);
  }

  /** L'entrepôt a changé : l'ancienne adresse désigne des données effacées. */
  protected async openPlanning(session: DemoSessionV1): Promise<void> {
    await this.router.navigate(['/planning'], { queryParams: demoPlanningQuery(session) });
  }
}
