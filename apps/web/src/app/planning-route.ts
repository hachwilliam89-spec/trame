import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  viewChild,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import type { DemoSessionV1 } from '@trame/shared/contracts/demo';
import { DemoVisit, isDemoVisitor, WebSession } from '@trame/web/auth/data-access';
import { ScenarioImportDialog } from '@trame/web/demo/feature-import';
import { PlanningPage } from '@trame/web/scheduling/feature-planning';
import { demoPlanningQuery } from './demo/demo-address';
import { demoEndLabel } from './demo/demo-end';
import { SpaceSwitch } from './space/space-switch';

/**
 * Assemble le planning et l'import de la démonstration (US-096) : ce sont deux contextes, qui ne
 * se connaissent pas. Un compte n'a que le planning, et deux actions tant que son espace est vide.
 */
@Component({
  selector: 'tr-planning-route',
  imports: [PlanningPage, RouterLink, ScenarioImportDialog],
  templateUrl: './planning-route.html',
  host: { tabindex: '-1' },
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PlanningRoute {
  private readonly session = inject(WebSession);
  protected readonly visit = inject(DemoVisit);
  protected readonly spaces = inject(SpaceSwitch);
  private readonly router = inject(Router);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  protected readonly importDialog = viewChild(ScenarioImportDialog);
  protected readonly isAccount = computed(() => !isDemoVisitor(this.session.identity()));
  protected readonly isOpeningDemo = computed(() => this.visit.busy() === 'entering');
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
