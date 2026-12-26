import { computed, DestroyRef, effect, inject, Injectable, signal, untracked } from '@angular/core';
import { isDemoVisitor, WebSession } from '@trame/web/auth/data-access';
import { AdjustmentState, PlanningState, ProposalState } from '@trame/web/scheduling/data-access';
import type { AdjustmentNotice } from '../adjustment/adjustment-notice';
import { failureNotice } from '../adjustment/adjustment-notice';
import { AdjustmentSession } from '../adjustment/adjustment-session';
import { adjustmentLabel } from '../adjustment/adjustment-text';
import { followedVisibility } from '../followed-visibility';
import { proposalCountLabel, proposalView, proposedCells } from './proposal-view';

const CHANGED_NOTICE: AdjustmentNotice = {
  tone: 'error',
  title: 'Le planning a changé entre-temps',
  text: 'Rien n’a été appliqué. Relisez la proposition avant de décider.',
};
const LOST_REFUSAL_NOTICE: AdjustmentNotice = {
  tone: 'error',
  title: 'Votre refus n’est pas enregistré',
  text: 'Le planning n’a pas changé. Réessayez dans un instant.',
};

/** Une proposition appliquée, et la version du planning qu'elle a donnée. */
interface AppliedProposal {
  label: string;
  version: number;
}

/**
 * Où en est la personne à qui un assistant propose des changements (#168) : celui qu'elle lit, sa
 * décision et ce qu'elle a donné. Fournie par la page, comme `AdjustmentSession`.
 */
@Injectable()
export class ProposalSession {
  private readonly planning = inject(PlanningState);
  private readonly adjustments = inject(AdjustmentState);
  private readonly proposals = inject(ProposalState);
  private readonly adjusting = inject(AdjustmentSession);
  private readonly session = inject(WebSession);

  private readonly shownId = signal<string | undefined>(undefined);
  private readonly appliedState = signal<AppliedProposal | undefined>(undefined);
  private readonly noticeState = signal<AdjustmentNotice | undefined>(undefined);
  private readonly reviewingState = signal(false);

  /** Écran étroit : vrai quand la proposition complète recouvre la page. */
  readonly isReviewing = this.reviewingState.asReadonly();
  readonly count = computed(() => this.proposals.proposals().length);
  private readonly index = computed(() => {
    const shownId = this.shownId();
    return Math.max(
      this.proposals.proposals().findIndex(({ id }) => id === shownId),
      0,
    );
  });
  readonly position = computed(() => this.index() + 1);
  private readonly shown = computed(() => this.proposals.proposals()[this.index()]);
  /** La proposition à lire ; aucune tant que le planning et son brouillon ne sont pas lus. */
  readonly current = computed(() => {
    const proposal = this.shown();
    const facts = this.adjusting.facts();
    if (!proposal || !facts || !this.adjusting.draft()) return undefined;
    return proposalView(proposal, facts);
  });
  /** Un autre ajustement depuis : « Annuler ce changement » annulerait le mauvais. */
  readonly applied = computed(() => {
    const applied = this.appliedState();
    return applied?.version === this.adjusting.draft()?.version ? applied : undefined;
  });
  readonly isOffered = computed(() => this.current() !== undefined || this.applied() !== undefined);
  /** Lu par les lecteurs d'écran : le panneau arrive sans prendre le focus. */
  readonly announcement = computed(() => {
    const proposal = this.current();
    if (proposal === undefined || this.applied()) return '';
    if (proposal.isOutdated) return 'Une proposition de Claude est dépassée.';
    return `${proposalCountLabel(this.count())}. ${proposal.heading}.`;
  });
  readonly isBusy = computed(() => this.adjustments.saving() || this.proposals.dismissing());
  readonly notice = computed(() => {
    const facts = this.adjusting.facts();
    const failure = this.adjustments.failure();
    return failure && facts ? failureNotice(failure, facts) : this.noticeState();
  });
  readonly cells = computed(() => {
    const proposal = this.shown();
    const facts = this.adjusting.facts();
    const isDecided = this.applied() !== undefined || proposal?.status !== 'PENDING';
    return proposal && facts && !isDecided ? proposedCells(proposal.adjustment, facts) : undefined;
  });

  constructor() {
    const isVisible = followedVisibility();
    // Seul le visiteur d'une démo peut autoriser un assistant : un compte n'a rien à demander.
    const followedId = computed(() =>
      isDemoVisitor(this.session.identity()) ? this.planning.latestSchedule()?.id : undefined,
    );
    // Pont vers la façade, qui relit régulièrement (lecture seule).
    effect(() => {
      const generationId = followedId();
      const isShown = isVisible();
      untracked(() => {
        if (generationId === undefined) this.proposals.leave();
        else if (isShown) this.proposals.follow(generationId);
        else this.proposals.pause();
      });
    });
    inject(DestroyRef).onDestroy(() => this.proposals.leave());
  }

  review(): void {
    this.reviewingState.set(true);
  }

  stopReviewing(): void {
    this.reviewingState.set(false);
  }

  next(): void {
    const proposals = this.proposals.proposals();
    this.forgetNotice();
    this.shownId.set(proposals[(this.index() + 1) % proposals.length]?.id);
  }

  async apply(): Promise<void> {
    const proposal = this.shown();
    const facts = this.adjusting.facts();
    if (proposal === undefined || facts === undefined) return;
    const label = `${adjustmentLabel(proposal.adjustment, facts)}.`;
    this.forgetNotice();
    if (await this.adjustments.applyProposal(proposal.id)) {
      this.appliedState.set({ label, version: this.adjusting.draft()?.version ?? 0 });
      this.stopReviewing();
      this.proposals.settle(proposal.id);
    } else if (this.adjustments.failure()?.kind === 'changed') {
      await this.retry();
      this.noticeState.set(CHANGED_NOTICE);
    }
  }

  async dismiss(): Promise<void> {
    const proposal = this.shown();
    if (proposal === undefined) return;
    this.forgetNotice();
    if (await this.proposals.dismiss(proposal.id)) this.stopReviewing();
    else this.noticeState.set(LOST_REFUSAL_NOTICE);
  }

  async undo(): Promise<void> {
    this.forgetNotice();
    if (await this.adjustments.revise('undo')) this.finish();
  }

  /** Garde le changement appliqué, et passe à la suite. */
  finish(): void {
    this.appliedState.set(undefined);
    this.forgetNotice();
  }

  /** Relit le planning et ce que l'assistant en propose. */
  async retry(): Promise<void> {
    await this.adjustments.reload();
    this.proposals.refresh();
  }

  private forgetNotice(): void {
    this.noticeState.set(undefined);
    this.adjustments.forgetFailure();
  }
}
