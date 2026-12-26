import { type AdjustmentProposal, outdated, startsFrom } from '@trame/api/scheduling/domain';
import type { AdjustmentCheckV1 } from '@trame/shared/contracts';
import type { AdjustmentChecker } from '../adjustment/adjustment-checker';
import { AdjustmentCheckUnavailableError } from '../adjustment/adjustment.errors';
import type { CurrentPlanning, GetCurrentPlanning } from '../draft/get-current-planning';
import type { AdjustmentProposals, ProposalWeek } from './adjustment-proposals';

const RECENT_PROPOSALS = 10;

export interface ReviewedProposal {
  readonly proposal: AdjustmentProposal;
  /** Verdict sur le planning affiché. Absent : proposition dépassée, ou moteur indisponible. */
  readonly check: AdjustmentCheckV1 | undefined;
}

/**
 * Relit les propositions d'une semaine sur le planning affiché. Celles qui ne s'y appliquent plus
 * deviennent dépassées, et cet état est enregistré : il ne change plus ensuite.
 */
export class ReviewProposals {
  constructor(
    private readonly proposals: AdjustmentProposals,
    private readonly getCurrentPlanning: GetCurrentPlanning,
    private readonly checker: AdjustmentChecker,
  ) {}

  /** Celles que la personne voit encore, de la plus ancienne à la plus récente. */
  async execute(week: ProposalWeek): Promise<ReviewedProposal[]> {
    const open = await this.proposals.listOpen(week);
    const pending = open.filter(({ status }) => status === 'PENDING');
    // Cas de loin le plus fréquent : l'écran demande souvent, et il n'y a rien à vérifier.
    if (pending.length === 0) {
      return open.map((proposal) => ({ proposal, check: undefined }));
    }
    const checks = await this.checkPending(pending, await this.getCurrentPlanning.execute(week));
    const reviewed: ReviewedProposal[] = [];
    for (const proposal of open) {
      reviewed.push(await this.settle(proposal, checks));
    }
    return reviewed;
  }

  /** Les dernières, décidées ou non, une fois leur état remis à jour. */
  async recent(week: ProposalWeek): Promise<AdjustmentProposal[]> {
    await this.execute(week);
    return this.proposals.listRecent(week, RECENT_PROPOSALS);
  }

  /**
   * Le verdict de chaque proposition encore applicable, par identifiant. `undefined` : le moteur
   * n'a pas répondu, elle attend toujours. Absente : elle est dépassée.
   */
  private async checkPending(
    pending: readonly AdjustmentProposal[],
    current: CurrentPlanning,
  ): Promise<Map<string, AdjustmentCheckV1 | undefined>> {
    const { planning } = current;
    const applicable = pending.filter((proposal) => stillStartsFrom(proposal, current));
    if (planning === undefined || applicable.length === 0) {
      return new Map();
    }
    try {
      const { checks } = await this.checker.check({
        problem: planning.generation.problem,
        assignments: planning.adjusted.schedule.assignments,
        adjustments: applicable.map(({ adjustment }) => adjustment),
      });
      const verdicts = applicable.map(({ id }, index) => [id, checks[index]] as const);
      return new Map(verdicts.filter(([, check]) => check?.accepted === true));
    } catch (error) {
      if (!(error instanceof AdjustmentCheckUnavailableError)) {
        throw error;
      }
      return new Map(applicable.map(({ id }) => [id, undefined]));
    }
  }

  private async settle(
    proposal: AdjustmentProposal,
    checks: ReadonlyMap<string, AdjustmentCheckV1 | undefined>,
  ): Promise<ReviewedProposal> {
    if (proposal.status !== 'PENDING') {
      return { proposal, check: undefined };
    }
    if (checks.has(proposal.id)) {
      return { proposal, check: checks.get(proposal.id) };
    }
    const settled = outdated(proposal);
    await this.proposals.save(settled);
    return { proposal: settled, check: undefined };
  }
}

/** Même calcul, même scénario, et personne d'autre sur les créneaux touchés. */
function stillStartsFrom(
  proposal: AdjustmentProposal,
  { latestAttempt, planning }: CurrentPlanning,
): boolean {
  if (planning === undefined || latestAttempt === undefined || planning.hasScenarioChanged) {
    return false;
  }
  const wasRecalculated =
    planning.generation.id !== proposal.generationId ||
    Temporal.Instant.compare(latestAttempt.createdAt, proposal.createdAt) > 0;
  return !wasRecalculated && startsFrom(proposal, planning.adjusted.schedule.assignments);
}
