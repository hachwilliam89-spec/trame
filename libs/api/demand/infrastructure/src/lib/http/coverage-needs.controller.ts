import { Body, Controller, Get, Put, Query, UseInterceptors } from '@nestjs/common';
import { DefineWeeklyCoverage, GetWeeklyCoverage } from '@trame/api/demand/application';
import { type Actor, CurrentActor, RequireRoles } from '@trame/platform/auth';
import { ErrorMappingInterceptor } from '@trame/platform/problem-details';
import { ZodValidationPipe } from '@trame/platform/zod-validation';
import {
  type DefineWeeklyCoverageRequestV1,
  type WeeklyCoverageQueryV1,
  type WeeklyCoverageV1,
  defineWeeklyCoverageRequestV1,
  roleV1,
  weeklyCoverageQueryV1,
} from '@trame/shared/contracts';
import { demandErrorMappings } from './demand-error-mappings';
import { toWeeklyCoverageV1, undefinedWeeklyCoverageV1 } from './presenters';

/**
 * Besoins de couverture d'un site pour une semaine, lus et définis par un admin ou un manager de
 * son organisation. La définition remplace toute la semaine, sur la révision lue (US-094).
 */
@Controller('coverage-needs')
@UseInterceptors(new ErrorMappingInterceptor(demandErrorMappings))
export class CoverageNeedsController {
  constructor(
    private readonly getWeeklyCoverage: GetWeeklyCoverage,
    private readonly defineWeeklyCoverage: DefineWeeklyCoverage,
  ) {}

  @Get()
  @RequireRoles(roleV1.enum.admin, roleV1.enum.manager)
  async get(
    @CurrentActor() actor: Actor,
    @Query(new ZodValidationPipe(weeklyCoverageQueryV1)) query: WeeklyCoverageQueryV1,
  ): Promise<WeeklyCoverageV1> {
    const weekStartsOn = Temporal.PlainDate.from(query.weekStartsOn);
    const coverage = await this.getWeeklyCoverage.execute({
      organizationId: actor.organizationId,
      siteId: query.siteId,
      weekStartsOn,
    });
    if (coverage === undefined) {
      return undefinedWeeklyCoverageV1(query.siteId, weekStartsOn);
    }
    return toWeeklyCoverageV1(coverage);
  }

  /** Un besoin à 0 supprime la case ; la réponse est la semaine relue, avec sa nouvelle révision. */
  @Put()
  @RequireRoles(roleV1.enum.admin, roleV1.enum.manager)
  async define(
    @CurrentActor() actor: Actor,
    @Query(new ZodValidationPipe(weeklyCoverageQueryV1)) query: WeeklyCoverageQueryV1,
    @Body(new ZodValidationPipe(defineWeeklyCoverageRequestV1)) body: DefineWeeklyCoverageRequestV1,
  ): Promise<WeeklyCoverageV1> {
    const coverage = await this.defineWeeklyCoverage.execute({
      organizationId: actor.organizationId,
      siteId: query.siteId,
      weekStartsOn: Temporal.PlainDate.from(query.weekStartsOn),
      needs: body.needs.map((need) => ({
        date: Temporal.PlainDate.from(need.date),
        shiftTemplateId: need.shiftTemplateId,
        positionId: need.positionId,
        requiredCount: need.requiredCount,
      })),
      expectedRevision: body.expectedRevision,
    });
    return toWeeklyCoverageV1(coverage);
  }
}
