import { Body, Controller, HttpCode, Param, Post, UseInterceptors } from '@nestjs/common';
import { CheckAdjustments } from '@trame/api/scheduling/application';
import { type Actor, CurrentActor, RequireRoles } from '@trame/platform/auth';
import { ZodValidationPipe } from '@trame/platform/zod-validation';
import {
  type AdjustmentChecksV1,
  type CheckAdjustmentsRequestV1,
  checkAdjustmentsRequestV1,
} from '@trame/shared/contracts';
import { adjustmentErrors } from './adjustment-errors';
import { generationIdPipe } from './schedule-generation-errors';

@Controller('schedule-generations/:generationId/adjustment-checks')
@RequireRoles('admin', 'manager')
@UseInterceptors(adjustmentErrors)
export class AdjustmentChecksController {
  constructor(private readonly checkAdjustments: CheckAdjustments) {}

  /** Rien n'est créé : la réponse est le verdict (200), et la demande n'a pas de clé d'idempotence. */
  @Post()
  @HttpCode(200)
  check(
    @CurrentActor() actor: Actor,
    @Param('generationId', generationIdPipe) generationId: string,
    @Body(new ZodValidationPipe(checkAdjustmentsRequestV1)) body: CheckAdjustmentsRequestV1,
  ): Promise<AdjustmentChecksV1> {
    return this.checkAdjustments.execute({
      organizationId: actor.organizationId,
      generationId,
      adjustments: body.adjustments,
    });
  }
}
