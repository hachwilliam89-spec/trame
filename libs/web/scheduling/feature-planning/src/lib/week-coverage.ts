import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import type { GridChanges } from './planning-versions';
import type { PlanningView } from './planning-view';

/**
 * Vue Par poste : chaque besoin de la semaine face aux personnes affectées. Elle remplace
 * l'ancienne section « Couverture du site » : chaque manque y garde son jour, son créneau et
 * son poste.
 */
@Component({
  selector: 'tr-week-coverage',
  templateUrl: './week-coverage.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WeekCoverage {
  readonly view = input.required<PlanningView>();
  readonly changes = input<GridChanges>();
}
