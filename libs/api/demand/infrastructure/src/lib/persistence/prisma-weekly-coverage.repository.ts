import { Injectable } from '@nestjs/common';
import {
  type Prisma,
  Database,
  dateToInstant,
  dateToPlainDate,
  instantToDate,
  plainDateToDate,
} from '@trame/api/database';
import {
  type WeeklyCoverageRepository,
  WeeklyCoverageChangedError,
} from '@trame/api/demand/application';
import { WeeklyCoverage } from '@trame/api/demand/domain';

type WeeklyCoverageRecord = Prisma.WeeklyCoverageModel & { needs: Prisma.CoverageNeedModel[] };

/** Semaines dans `demand.weekly_coverages`, et leurs besoins dans `demand.coverage_needs`. */
@Injectable()
export class PrismaWeeklyCoverageRepository implements WeeklyCoverageRepository {
  constructor(private readonly database: Database) {}

  async save(coverage: WeeklyCoverage): Promise<void> {
    const week = {
      organizationId: coverage.organizationId,
      siteId: coverage.siteId,
      weekStartsOn: plainDateToDate(coverage.weekStartsOn),
    };
    const needs = coverage.needs.map((need) => ({
      ...week,
      date: plainDateToDate(need.date),
      shiftTemplateId: need.shiftTemplateId,
      positionId: need.positionId,
      requiredCount: need.requiredCount,
    }));
    await this.database.transaction(async (transaction) => {
      const advanced = await advanceRevision(transaction, coverage);
      if (!advanced) {
        throw new WeeklyCoverageChangedError();
      }
      await transaction.coverageNeed.deleteMany({ where: week });
      await transaction.coverageNeed.createMany({ data: needs });
    });
  }

  async find(
    organizationId: string,
    siteId: string,
    weekStartsOn: Temporal.PlainDate,
  ): Promise<WeeklyCoverage | undefined> {
    const record = await this.database.client.weeklyCoverage.findUnique({
      where: {
        organizationId_siteId_weekStartsOn: {
          organizationId,
          siteId,
          weekStartsOn: plainDateToDate(weekStartsOn),
        },
      },
      include: { needs: true },
    });
    if (record === null) {
      return undefined;
    }
    return toWeeklyCoverage(record);
  }
}

/**
 * Passe la semaine à `coverage.revision`, seulement depuis la révision précédente, en une seule
 * instruction : vérification et écriture sont atomiques. La transaction tient ensuite la ligne,
 * donc de deux écritures fondées sur la même révision, la seconde ne trouve plus cette révision.
 * `false` si la semaine a changé entre-temps (US-094).
 */
async function advanceRevision(
  transaction: Prisma.TransactionClient,
  coverage: WeeklyCoverage,
): Promise<boolean> {
  if (coverage.revision === 1) {
    return (await insertFirstRevision(transaction, coverage)) === 1;
  }
  const updatedRows = await transaction.$executeRaw`
    UPDATE demand.weekly_coverages
    SET revision = ${coverage.revision}, updated_at = ${instantToDate(coverage.updatedAt)}
    WHERE organization_id = ${coverage.organizationId}::uuid
      AND site_id = ${coverage.siteId}::uuid
      AND week_starts_on = ${coverage.weekStartsOn.toString()}::date
      AND revision = ${coverage.revision - 1}
  `;
  return updatedRows === 1;
}

/** Première définition : n'insère rien si une autre écriture a déjà créé la semaine. */
function insertFirstRevision(
  transaction: Prisma.TransactionClient,
  coverage: WeeklyCoverage,
): Promise<number> {
  return transaction.$executeRaw`
    INSERT INTO demand.weekly_coverages
      (organization_id, site_id, week_starts_on, revision, updated_at)
    VALUES (
      ${coverage.organizationId}::uuid,
      ${coverage.siteId}::uuid,
      ${coverage.weekStartsOn.toString()}::date,
      1,
      ${instantToDate(coverage.updatedAt)}
    )
    ON CONFLICT (organization_id, site_id, week_starts_on) DO NOTHING
  `;
}

function toWeeklyCoverage(record: WeeklyCoverageRecord): WeeklyCoverage {
  return WeeklyCoverage.create({
    organizationId: record.organizationId,
    siteId: record.siteId,
    weekStartsOn: dateToPlainDate(record.weekStartsOn),
    needs: record.needs.map((need) => ({
      date: dateToPlainDate(need.date),
      shiftTemplateId: need.shiftTemplateId,
      positionId: need.positionId,
      requiredCount: need.requiredCount,
    })),
    revision: record.revision,
    updatedAt: dateToInstant(record.updatedAt),
  });
}
