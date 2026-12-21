import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  untracked,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { ComparisonState, readComparisonAddress } from '@trame/web/scheduling/data-access';
import { comparisonRefusal } from './compare-generations';
import { comparisonPageModel } from './comparison-page-view';
import { ReadableChange } from './readable-change';

/**
 * Page de comparaison : `/planning/comparaison?avant=<uuid>&apres=<uuid>` (US-095). L'adresse
 * suffit à rouvrir ou partager la même comparaison ; la façade vérifie les deux générations.
 */
@Component({
  selector: 'tr-comparison-page',
  imports: [NgTemplateOutlet, ReadableChange, RouterLink],
  templateUrl: './comparison-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ComparisonPage {
  protected readonly comparison = inject(ComparisonState);
  private readonly query = toSignal(inject(ActivatedRoute).queryParamMap);

  protected readonly address = computed(() => {
    const query = this.query();
    return readComparisonAddress(query?.get('avant') ?? null, query?.get('apres') ?? null);
  });
  protected readonly page = computed(() => {
    const generations = this.comparison.generations();
    const catalog = this.comparison.catalog();
    if (generations === undefined || catalog === undefined) return undefined;
    return comparisonPageModel(generations.before, generations.after, catalog);
  });
  protected readonly refusal = computed(() => {
    const generations = this.comparison.generations();
    if (generations === undefined) return undefined;
    return comparisonRefusal(generations.before, generations.after);
  });

  constructor() {
    // Pont vers la façade : chaque nouvelle adresse ouvre sa comparaison (lecture seule).
    effect(() => {
      const address = this.address();
      if (address === undefined) return;
      untracked(() => void this.comparison.open(address));
    });
  }

  protected reload(): void {
    const address = this.address();
    if (address !== undefined) void this.comparison.open(address);
  }
}
