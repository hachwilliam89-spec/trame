import { Injectable } from '@nestjs/common';
import { Database, type Prisma, dateToInstant, instantToDate } from '@trame/api/database';
import { type ScheduleDrafts, ScheduleDraftChangedError } from '@trame/api/scheduling/application';
import type { ScheduleDraft } from '@trame/api/scheduling/domain';
import { adjustmentViolationV1, scheduleAdjustmentV1 } from '@trame/shared/contracts';
import { z } from 'zod';

const FIRST_VERSION = 1;

/** Relu à chaque lecture : une ligne altérée ne passe pas inaperçue. */
const storedAdjustments = z.array(
  z.object({ adjustment: scheduleAdjustmentV1, violations: z.array(adjustmentViolationV1) }),
);

/** Brouillons dans `scheduling.schedule_drafts`, une ligne par planning ajusté. */
@Injectable()
export class PrismaScheduleDrafts implements ScheduleDrafts {
  constructor(private readonly database: Database) {}

  async find(organizationId: string, generationId: string): Promise<ScheduleDraft | undefined> {
    const record = await this.database.client.scheduleDraft.findUnique({
      where: { generationId_organizationId: { generationId, organizationId } },
    });
    return record === null ? undefined : toScheduleDraft(record);
  }

  async save(draft: ScheduleDraft): Promise<void> {
    if (await this.advanceVersion(draft)) {
      return;
    }
    const current = await this.find(draft.organizationId, draft.generationId);
    throw new ScheduleDraftChangedError(current?.version ?? 0);
  }

  /**
   * Écrit en une seule instruction, seulement depuis la version précédente : de deux écritures
   * simultanées, la seconde attend la première puis ne trouve plus cette version.
   */
  private async advanceVersion(draft: ScheduleDraft): Promise<boolean> {
    const data = toRecord(draft);
    const { generationId, organizationId } = draft;
    if (draft.version === FIRST_VERSION) {
      const inserted = await this.database.client.scheduleDraft.createMany({
        data: { ...data, generationId, organizationId },
        skipDuplicates: true,
      });
      return inserted.count === 1;
    }
    const updated = await this.database.client.scheduleDraft.updateMany({
      where: { generationId, organizationId, version: draft.version - 1 },
      data,
    });
    return updated.count === 1;
  }
}

function toRecord(draft: ScheduleDraft) {
  if (draft.updatedAt === undefined) {
    throw new Error('Un brouillon jamais ajusté ne s’enregistre pas.');
  }
  return {
    version: draft.version,
    adjustments: storedAdjustments.parse(draft.adjustments),
    appliedCount: draft.appliedCount,
    updatedAt: instantToDate(draft.updatedAt),
  };
}

function toScheduleDraft(record: Prisma.ScheduleDraftModel): ScheduleDraft {
  return {
    organizationId: record.organizationId,
    generationId: record.generationId,
    version: record.version,
    adjustments: storedAdjustments.parse(record.adjustments),
    appliedCount: record.appliedCount,
    updatedAt: dateToInstant(record.updatedAt),
  };
}
