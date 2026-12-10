import { Body, Controller, Get, Param, Put, UseInterceptors } from '@nestjs/common';
import { DefineSiteRuleParameters, GetSiteRuleParameters } from '@trame/api/rules/application';
import { type Actor, CurrentActor, RequireRoles } from '@trame/platform/auth';
import { ErrorMappingInterceptor } from '@trame/platform/problem-details';
import { ZodValidationPipe } from '@trame/platform/zod-validation';
import {
  type DefineSiteRuleParametersRequestV1,
  type SiteRuleParametersV1,
  defineSiteRuleParametersRequestV1,
  roleV1,
} from '@trame/shared/contracts';
import { toSiteRuleParametersV1 } from './presenters';
import { resourceIdPipe } from './resource-id.pipe';
import { rulesErrorMappings } from './rules-error-mappings';

/** Paramètres des règles d'un site, lus et définis par un admin ou un manager (US-094). */
@Controller('sites/:siteId/rule-parameters')
@UseInterceptors(new ErrorMappingInterceptor(rulesErrorMappings))
export class RuleParametersController {
  constructor(
    private readonly getSiteRuleParameters: GetSiteRuleParameters,
    private readonly defineSiteRuleParameters: DefineSiteRuleParameters,
  ) {}

  @Get()
  @RequireRoles(roleV1.enum.admin, roleV1.enum.manager)
  async get(
    @CurrentActor() actor: Actor,
    @Param('siteId', resourceIdPipe) siteId: string,
  ): Promise<SiteRuleParametersV1> {
    const parameters = await this.getSiteRuleParameters.execute({
      organizationId: actor.organizationId,
      siteId,
    });
    return toSiteRuleParametersV1(parameters);
  }

  /** Remplace les trois valeurs sur la révision lue ; la réponse porte la nouvelle révision. */
  @Put()
  @RequireRoles(roleV1.enum.admin, roleV1.enum.manager)
  async define(
    @CurrentActor() actor: Actor,
    @Param('siteId', resourceIdPipe) siteId: string,
    @Body(new ZodValidationPipe(defineSiteRuleParametersRequestV1))
    body: DefineSiteRuleParametersRequestV1,
  ): Promise<SiteRuleParametersV1> {
    const parameters = await this.defineSiteRuleParameters.execute({
      organizationId: actor.organizationId,
      siteId,
      values: body.values,
      expectedRevision: body.expectedRevision,
      updatedBy: actor.userId,
    });
    return toSiteRuleParametersV1(parameters);
  }
}
