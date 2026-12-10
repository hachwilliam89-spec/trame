import { Injectable } from '@nestjs/common';
import { type Prisma, Database, dateToInstant, instantToDate } from '@trame/api/database';
import {
  RuleParametersChangedError,
  type SiteRuleParametersRepository,
} from '@trame/api/rules/application';
import { SiteRuleParameters } from '@trame/api/rules/domain';

/** Paramètres des règles dans `rules.site_rule_parameters`, une ligne par site. */
@Injectable()
export class PrismaSiteRuleParametersRepository implements SiteRuleParametersRepository {
  constructor(private readonly database: Database) {}

  async find(organizationId: string, siteId: string): Promise<SiteRuleParameters | undefined> {
    const record = await this.database.client.siteRuleParameters.findUnique({
      where: { organizationId_siteId: { organizationId, siteId } },
    });
    if (record === null) {
      return undefined;
    }
    return toSiteRuleParameters(record);
  }

  async save(parameters: SiteRuleParameters): Promise<void> {
    // Vérification et écriture en une seule instruction : de deux écritures fondées sur la même
    // révision, la seconde ne la trouve plus (US-094).
    let writtenRows: number;
    if (parameters.revision === 1) {
      writtenRows = await this.insertFirstRevision(parameters);
    } else {
      writtenRows = await this.updateFromPreviousRevision(parameters);
    }
    if (writtenRows !== 1) {
      throw new RuleParametersChangedError();
    }
  }

  /** Première définition : n'insère rien si une autre écriture a déjà défini le site. */
  private insertFirstRevision(parameters: SiteRuleParameters): Promise<number> {
    return this.database.client.$executeRaw`
      INSERT INTO rules.site_rule_parameters (
        organization_id, site_id, minimum_daily_rest_minutes, maximum_daily_minutes,
        maximum_weekly_minutes, revision, updated_at, updated_by
      )
      VALUES (
        ${parameters.organizationId}::uuid, ${parameters.siteId}::uuid,
        ${parameters.values.REPOS_QUOTIDIEN_MIN}, ${parameters.values.DUREE_QUOTIDIENNE_MAX},
        ${parameters.values.DUREE_HEBDOMADAIRE_MAX}, 1, ${updatedAtOf(parameters)},
        ${parameters.updatedBy}::uuid
      )
      ON CONFLICT (organization_id, site_id) DO NOTHING
    `;
  }

  private updateFromPreviousRevision(parameters: SiteRuleParameters): Promise<number> {
    return this.database.client.$executeRaw`
      UPDATE rules.site_rule_parameters
      SET minimum_daily_rest_minutes = ${parameters.values.REPOS_QUOTIDIEN_MIN},
          maximum_daily_minutes = ${parameters.values.DUREE_QUOTIDIENNE_MAX},
          maximum_weekly_minutes = ${parameters.values.DUREE_HEBDOMADAIRE_MAX},
          revision = ${parameters.revision},
          updated_at = ${updatedAtOf(parameters)},
          updated_by = ${parameters.updatedBy}::uuid
      WHERE organization_id = ${parameters.organizationId}::uuid
        AND site_id = ${parameters.siteId}::uuid
        AND revision = ${parameters.revision - 1}
    `;
  }
}

/** Seuls les paramètres définis sont enregistrés : ils ont toujours un instant de définition. */
function updatedAtOf(parameters: SiteRuleParameters): Date {
  if (parameters.updatedAt === undefined) {
    throw new RangeError('Des paramètres enregistrés ont toujours un instant de définition.');
  }
  return instantToDate(parameters.updatedAt);
}

function toSiteRuleParameters(record: Prisma.SiteRuleParametersModel): SiteRuleParameters {
  return SiteRuleParameters.create({
    organizationId: record.organizationId,
    siteId: record.siteId,
    values: {
      REPOS_QUOTIDIEN_MIN: record.minimumDailyRestMinutes,
      DUREE_QUOTIDIENNE_MAX: record.maximumDailyMinutes,
      DUREE_HEBDOMADAIRE_MAX: record.maximumWeeklyMinutes,
    },
    revision: record.revision,
    updatedAt: dateToInstant(record.updatedAt),
    updatedBy: record.updatedBy,
  });
}
