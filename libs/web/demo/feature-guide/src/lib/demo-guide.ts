import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  output,
  untracked,
} from '@angular/core';
import { Router } from '@angular/router';
import { ScenarioEditing } from '@trame/web/scheduling/data-access';
import { GuideBubble } from './guide-bubble';
import { type BubbleAction, bubbleContent, stepSummary } from './guide-messages';
import { GuideProgress } from './guide-progress';

/** Le guide à bulles du visiteur (US-097) : la bulle de l'étape, ou de quoi y revenir. */
@Component({
  selector: 'tr-demo-guide',
  imports: [GuideBubble],
  templateUrl: './demo-guide.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DemoGuide {
  /** La mission part du scénario initial : l'application demande s'il faut y revenir. */
  readonly resetRequested = output<void>();
  /** Le bouton pressé a disparu avec la bulle : l'application replace le focus. */
  readonly closed = output<void>();

  protected readonly progress = inject(GuideProgress);
  private readonly editing = inject(ScenarioEditing);
  private readonly router = inject(Router);

  protected readonly content = computed(() => {
    const current = this.progress.current();
    return current === undefined ? undefined : bubbleContent(current.step, current.facts);
  });
  protected readonly announcement = computed(() => {
    const content = this.content();
    return content === undefined ? '' : stepSummary(content);
  });
  protected readonly guess = computed(() => this.progress.current()?.facts.guess);

  constructor() {
    effect(() => {
      if (this.progress.needsReset()) untracked(() => this.resetRequested.emit());
    });
    effect(() => {
      const isPanelOpen = this.editing.isPanelOpen();
      // Quitter la page ferme le panneau : ce n'est pas un choix du visiteur.
      const isLeaving = this.router.currentNavigation() !== null || this.progress.isAway();
      if (!isLeaving) untracked(() => this.progress.rememberPanel(isPanelOpen));
    });
  }

  /** Réponse à « Revenir au scénario initial ? », que le bandeau pose aussi sans le guide. */
  answerReset(isAccepted: boolean): void {
    if (!this.progress.wasAsked()) return;
    if (isAccepted) this.progress.offerAgain();
    else this.quit();
  }

  protected act(kind: BubbleAction['kind']): void {
    if (kind === 'next') this.progress.advance();
    if (kind === 'restart') this.progress.restart();
    if (kind === 'leave') this.quit();
  }

  protected quit(): void {
    this.progress.quit();
    this.closed.emit();
  }
}
