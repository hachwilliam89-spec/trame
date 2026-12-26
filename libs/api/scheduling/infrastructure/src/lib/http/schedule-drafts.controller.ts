import { Body, Controller, Get, HttpCode, Param, Post, UseInterceptors } from '@nestjs/common';
import {
  AdjustSchedule,
  type DraftRevision,
  GetScheduleDraft,
  ReviseScheduleDraft,
} from '@trame/api/scheduling/application';
import { type Actor, CurrentActor, RequireRoles } from '@trame/platform/auth';
import { ZodValidationPipe } from '@trame/platform/zod-validation';
import {
  type AdjustScheduleRequestV1,
  type ReviseScheduleDraftRequestV1,
  type ScheduleDraftV1,
  adjustScheduleRequestV1,
  reviseScheduleDraftRequestV1,
} from '@trame/shared/contracts';
import { adjustmentErrors } from './adjustment-errors';
import { toScheduleDraftV1 } from './schedule-draft-presenter';
import { generationIdPipe } from './schedule-generation-errors';

const revisionPipe = new ZodValidationPipe(reviseScheduleDraftRequestV1);

/**
 * Brouillon d'un planning (US-073). Chaque écriture rend le brouillon à jour (200). Pas de clé
 * d'idempotence : la version attendue empêche déjà d'appliquer deux fois la même demande.
 */
@Controller('schedule-generations/:generationId/draft')
@RequireRoles('admin', 'manager')
@UseInterceptors(adjustmentErrors)
export class ScheduleDraftsController {
  constructor(
    private readonly getDraft: GetScheduleDraft,
    private readonly adjustSchedule: AdjustSchedule,
    private readonly reviseDraft: ReviseScheduleDraft,
  ) {}

  @Get()
  async get(
    @CurrentActor() actor: Actor,
    @Param('generationId', generationIdPipe) generationId: string,
  ): Promise<ScheduleDraftV1> {
    const { organizationId } = actor;
    return toScheduleDraftV1(await this.getDraft.execute({ organizationId, generationId }));
  }

  @Post('adjustments')
  @HttpCode(200)
  async adjust(
    @CurrentActor() actor: Actor,
    @Param('generationId', generationIdPipe) generationId: string,
    @Body(new ZodValidationPipe(adjustScheduleRequestV1)) body: AdjustScheduleRequestV1,
  ): Promise<ScheduleDraftV1> {
    const adjusted = await this.adjustSchedule.execute({
      organizationId: actor.organizationId,
      generationId,
      expectedVersion: body.expectedVersion,
      adjustment: body.adjustment,
    });
    return toScheduleDraftV1(adjusted);
  }

  @Post('undo')
  @HttpCode(200)
  undo(
    @CurrentActor() actor: Actor,
    @Param('generationId', generationIdPipe) generationId: string,
    @Body(revisionPipe) body: ReviseScheduleDraftRequestV1,
  ): Promise<ScheduleDraftV1> {
    return this.revise('UNDO', actor, generationId, body);
  }

  @Post('redo')
  @HttpCode(200)
  redo(
    @CurrentActor() actor: Actor,
    @Param('generationId', generationIdPipe) generationId: string,
    @Body(revisionPipe) body: ReviseScheduleDraftRequestV1,
  ): Promise<ScheduleDraftV1> {
    return this.revise('REDO', actor, generationId, body);
  }

  /** « Revenir au planning calculé ». */
  @Post('abandon')
  @HttpCode(200)
  abandon(
    @CurrentActor() actor: Actor,
    @Param('generationId', generationIdPipe) generationId: string,
    @Body(revisionPipe) body: ReviseScheduleDraftRequestV1,
  ): Promise<ScheduleDraftV1> {
    return this.revise('ABANDON', actor, generationId, body);
  }

  private async revise(
    revision: DraftRevision,
    actor: Actor,
    generationId: string,
    body: ReviseScheduleDraftRequestV1,
  ): Promise<ScheduleDraftV1> {
    const revised = await this.reviseDraft.execute({
      organizationId: actor.organizationId,
      generationId,
      expectedVersion: body.expectedVersion,
      revision,
    });
    return toScheduleDraftV1(revised);
  }
}
