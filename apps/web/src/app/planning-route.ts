import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  viewChild,
} from '@angular/core';
import { Router } from '@angular/router';
import type { DemoSessionV1 } from '@trame/shared/contracts/demo';
import { DemoVisit, isDemoVisitor, WebSession } from '@trame/web/auth/data-access';
import { ScenarioImportDialog } from '@trame/web/demo/feature-import';
import { PlanningPage } from '@trame/web/scheduling/feature-planning';
import { demoPlanningQuery } from './demo/demo-address';
import { demoEndLabel } from './demo/demo-end';

/**
 * Assemble le planning et l'import de la démonstration (US-096) : ce sont deux contextes, qui ne
 * se connaissent pas. Un compte n'a que le planning.
 */
@Component({
  selector: 'tr-planning-route',
  imports: [PlanningPage, ScenarioImportDialog],
  templateUrl: './planning-route.html',
  host: { tabindex: '-1' },
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PlanningRoute {
  private readonly session = inject(WebSession);
  private readonly visit = inject(DemoVisit);
  private readonly router = inject(Router);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  protected readonly importDialog = viewChild(ScenarioImportDialog);
  /** Vide pour un compte, qui ne peut pas importer. */
  protected readonly demoEnd = computed(() => {
    const demoSession = this.visit.session();
    if (demoSession === undefined || !isDemoVisitor(this.session.identity())) return undefined;
    return demoEndLabel(demoSession);
  });

  /** L'entrepôt a changé : l'ancienne adresse désigne des données effacées. */
  protected async openImportedPlanning(session: DemoSessionV1): Promise<void> {
    await this.router.navigate(['/planning'], { queryParams: demoPlanningQuery(session) });
    // Le bouton pressé disparaît avec l'ancien entrepôt : la lecture reprend au nouveau planning.
    this.host.nativeElement.focus();
  }
}
