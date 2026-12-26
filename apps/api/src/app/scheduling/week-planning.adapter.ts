import { Injectable } from '@nestjs/common';
import { GetWeeklyCoverage } from '@trame/api/demand/application';
import { GetSiteRuleParameters } from '@trame/api/rules/application';
import type { WeekPlanningSource } from '@trame/api/scheduling/application';
import type { PlanningRuleLimits, WeekPlanning } from '@trame/api/scheduling/domain';
import { OrganizationPlanningReader } from './organization-planning.reader';
import { toRuleLimits } from './rule-limits';
import { type PlanningWeek, StaffPlanningReader } from './staff-planning.reader';

/**
 * Répond au contexte `scheduling` par les use cases publics de `organization`, `demand`, `staff`
 * et `rules`. L'adaptateur vit dans l'application, hors des contextes, qui ne s'importent pas entre
 * eux (AGENTS.md, règle 4).
 */
@Injectable()
export class WeekPlanningAdapter implements WeekPlanningSource {
  constructor(
    private readonly organization: OrganizationPlanningReader,
    private readonly staff: StaffPlanningReader,
    private readonly getWeeklyCoverage: GetWeeklyCoverage,
    private readonly getSiteRuleParameters: GetSiteRuleParameters,
  ) {}

  read(
    organizationId: string,
    siteId: string,
    weekStartsOn: Temporal.PlainDate,
  ): Promise<WeekPlanning | undefined> {
    return this.compose({ organizationId, siteId, weekStartsOn, pendingReferences: 'FREEZE' });
  }

  preview(
    organizationId: string,
    siteId: string,
    weekStartsOn: Temporal.PlainDate,
  ): Promise<WeekPlanning | undefined> {
    return this.compose({ organizationId, siteId, weekStartsOn, pendingReferences: 'KEEP' });
  }

  private async compose(week: PlanningWeek): Promise<WeekPlanning | undefined> {
    const { organizationId, siteId, weekStartsOn } = week;
    const timeZone = await this.organization.timeZoneOf(organizationId, siteId);
    if (timeZone === undefined) {
      return undefined;
    }
    const coverage = await this.getWeeklyCoverage.execute({ organizationId, siteId, weekStartsOn });
    const needs = coverage?.needs ?? [];
    const shifts = await this.organization.shiftsOf(organizationId, siteId, needs);
    return {
      siteId,
      weekStartsOn,
      timeZone,
      shifts,
      employees: await this.staff.employeesOf(organizationId, siteId),
      ...(await this.staff.absencesOf(week, shifts)),
      ruleLimits: await this.ruleLimitsOf(organizationId, siteId),
    };
  }

  /** Les valeurs du site, ou les valeurs légales tant qu'il n'en a pas défini (US-094). */
  private async ruleLimitsOf(organizationId: string, siteId: string): Promise<PlanningRuleLimits> {
    return toRuleLimits(await this.getSiteRuleParameters.execute({ organizationId, siteId }));
  }

  async hasSite(organizationId: string, siteId: string): Promise<boolean> {
    const timeZone = await this.organization.timeZoneOf(organizationId, siteId);
    return timeZone !== undefined;
  }
}
