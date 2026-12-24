import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/** Attente du planning initial d'un visiteur : ce qui est prêt, ce qui se calcule (US-021). */
@Component({
  selector: 'tr-first-calculation',
  templateUrl: './first-calculation.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FirstCalculation {
  readonly employeeCount = input.required<number>();
  readonly positionCount = input.required<number>();
}
