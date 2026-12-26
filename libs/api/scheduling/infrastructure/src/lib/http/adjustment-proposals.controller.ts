import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  UseInterceptors,
} from '@nestjs/common';
import {
  ApplyProposal,
  DismissProposal,
  GetScheduleGeneration,
  type ReviewedProposal,
  ReviewProposals,
} from '@trame/api/scheduling/application';
import { type Actor, CurrentActor, RequireRoles } from '@trame/platform/auth';
import { ProblemDetailsException } from '@trame/platform/problem-details';
import { ZodValidationPipe } from '@trame/platform/zod-validation';
import {
  type AdjustmentProposalsV1,
  type ApplyProposalRequestV1,
  applyProposalRequestV1,
  type ScheduleDraftV1,
} from '@trame/shared/contracts';
import { adjustmentErrors } from './adjustment-errors';
import { toScheduleDraftV1 } from './schedule-draft-presenter';
import { generationIdPipe } from './schedule-generation-errors';

type ProposalV1 = AdjustmentProposalsV1['proposals'][number];

/** Un identifiant mal formé désigne une proposition introuvable. */
const proposalIdPipe = new ParseUUIDPipe({
  exceptionFactory: () =>
    new ProblemDetailsException({ status: 404, detail: 'Proposition introuvable.' }),
});

/**
 * Changements proposés par un assistant, et la décision d'une personne (#168). Aucune route ne
 * permet d'en créer : seul le serveur MCP le fait.
 */
@Controller()
@RequireRoles('admin', 'manager')
@UseInterceptors(adjustmentErrors)
export class AdjustmentProposalsController {
  constructor(
    private readonly getGeneration: GetScheduleGeneration,
    private readonly reviewProposals: ReviewProposals,
    private readonly applyProposal: ApplyProposal,
    private readonly dismissProposal: DismissProposal,
  ) {}

  /** Les propositions de la semaine de ce planning que la personne n'a pas encore écartées. */
  @Get('schedule-generations/:generationId/proposals')
  async list(
    @CurrentActor() { organizationId }: Actor,
    @Param('generationId', generationIdPipe) generationId: string,
  ): Promise<AdjustmentProposalsV1> {
    const generation = await this.getGeneration.execute({ organizationId, generationId });
    const reviewed = await this.reviewProposals.execute(generation);
    return { proposals: reviewed.flatMap(toProposalV1) };
  }

  /** Rend le brouillon à jour (200). La version attendue empêche d'appliquer deux fois. */
  @Post('adjustment-proposals/:proposalId/apply')
  @HttpCode(200)
  async apply(
    @CurrentActor() { organizationId }: Actor,
    @Param('proposalId', proposalIdPipe) proposalId: string,
    @Body(new ZodValidationPipe(applyProposalRequestV1))
    { expectedVersion }: ApplyProposalRequestV1,
  ): Promise<ScheduleDraftV1> {
    return toScheduleDraftV1(
      await this.applyProposal.execute({ organizationId, proposalId, expectedVersion }),
    );
  }

  /** Refuse une proposition, ou retire celle qui est dépassée. */
  @Post('adjustment-proposals/:proposalId/dismiss')
  @HttpCode(204)
  dismiss(
    @CurrentActor() { organizationId }: Actor,
    @Param('proposalId', proposalIdPipe) proposalId: string,
  ): Promise<void> {
    return this.dismissProposal.execute({ organizationId, proposalId });
  }
}

/** Une proposition décidée n'est plus rendue : la liste est vide pour elle. */
function toProposalV1({ proposal, check }: ReviewedProposal): ProposalV1[] {
  const { id, generationId, adjustment, status, createdAt } = proposal;
  if (status !== 'PENDING' && status !== 'OUTDATED') {
    return [];
  }
  return [
    {
      id,
      generationId,
      adjustment,
      status,
      check: check ?? null,
      createdAt: createdAt.toString(),
    },
  ];
}
