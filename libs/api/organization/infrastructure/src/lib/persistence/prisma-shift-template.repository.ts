import { Injectable } from '@nestjs/common';
import type { ShiftTemplateRepository } from '@trame/api/organization/application';
import { ShiftBreak, ShiftTemplate } from '@trame/api/organization/domain';
import { type Prisma, Database, dateToInstant, instantToDate } from '@trame/api/database';
import { type Page, type PageRequest, pageFrom } from '@trame/platform/pagination';
import { afterCursor } from './after-cursor';
import { fromMinutesSinceMidnight, toMinutesSinceMidnight } from './local-time-minutes';

/** Créneaux types dans la table `organization.shift_templates`. */
@Injectable()
export class PrismaShiftTemplateRepository implements ShiftTemplateRepository {
  constructor(private readonly database: Database) {}

  async add(shiftTemplate: ShiftTemplate): Promise<void> {
    await this.database.client.shiftTemplate.create({ data: toRecord(shiftTemplate) });
  }

  async replace(shiftTemplate: ShiftTemplate): Promise<boolean> {
    // Vérification et écriture en une seule instruction : de deux écritures fondées sur la même
    // révision, la seconde ne la trouve plus (US-094).
    const updatedRows = await this.database.client.$executeRaw`
      UPDATE organization.shift_templates
      SET label = ${shiftTemplate.label},
          start_minute = ${toMinutesSinceMidnight(shiftTemplate.start)},
          end_minute = ${toMinutesSinceMidnight(shiftTemplate.end)},
          break_start_minute = ${toMinutesSinceMidnight(shiftTemplate.break.start)},
          break_duration_minutes = ${shiftTemplate.break.durationMinutes},
          revision = ${shiftTemplate.revision},
          updated_at = ${instantToDate(shiftTemplate.updatedAt)}
      WHERE id = ${shiftTemplate.id}::uuid
        AND site_id = ${shiftTemplate.siteId}::uuid
        AND organization_id = ${shiftTemplate.organizationId}::uuid
        AND revision = ${shiftTemplate.revision - 1}
    `;
    return updatedRows === 1;
  }

  async findById(
    organizationId: string,
    siteId: string,
    shiftTemplateId: string,
  ): Promise<ShiftTemplate | undefined> {
    const record = await this.database.client.shiftTemplate.findFirst({
      where: { id: shiftTemplateId, organizationId, siteId },
    });
    if (record === null) {
      return undefined;
    }
    return toShiftTemplate(record);
  }

  async listBySite(
    organizationId: string,
    siteId: string,
    page: PageRequest,
  ): Promise<Page<ShiftTemplate>> {
    const records = await this.database.client.shiftTemplate.findMany({
      where: { organizationId, siteId, id: afterCursor(page.after) },
      orderBy: { id: 'asc' },
      take: page.limit + 1,
    });
    return pageFrom(records.map(toShiftTemplate), page.limit);
  }
}

function toRecord(shiftTemplate: ShiftTemplate): Prisma.ShiftTemplateModel {
  return {
    id: shiftTemplate.id,
    organizationId: shiftTemplate.organizationId,
    siteId: shiftTemplate.siteId,
    label: shiftTemplate.label,
    startMinute: toMinutesSinceMidnight(shiftTemplate.start),
    endMinute: toMinutesSinceMidnight(shiftTemplate.end),
    breakStartMinute: toMinutesSinceMidnight(shiftTemplate.break.start),
    breakDurationMinutes: shiftTemplate.break.durationMinutes,
    createdAt: instantToDate(shiftTemplate.createdAt),
    revision: shiftTemplate.revision,
    updatedAt: instantToDate(shiftTemplate.updatedAt),
  };
}

function toShiftTemplate(record: Prisma.ShiftTemplateModel): ShiftTemplate {
  return ShiftTemplate.create({
    id: record.id,
    organizationId: record.organizationId,
    siteId: record.siteId,
    label: record.label,
    start: fromMinutesSinceMidnight(record.startMinute),
    end: fromMinutesSinceMidnight(record.endMinute),
    break: ShiftBreak.of(
      fromMinutesSinceMidnight(record.breakStartMinute),
      record.breakDurationMinutes,
    ),
    createdAt: dateToInstant(record.createdAt),
    revision: record.revision,
    updatedAt: dateToInstant(record.updatedAt),
  });
}
