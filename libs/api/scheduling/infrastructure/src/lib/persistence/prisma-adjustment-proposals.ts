import { Injectable } from '@nestjs/common';
import {
  Database,
  type DatabaseClient,
  dateToInstant,
  dateToPlainDate,
  instantToDate,
  plainDateToDate,
  type Prisma,
} from '@trame/api/database';
import type { AdjustmentProposals, ProposalWeek } from '@trame/api/scheduling/application';
import type { AdjustmentProposal } from '@trame/api/scheduling/domain';
import { scheduleAdjustmentV1, scheduleAssignmentV1 } from '@trame/shared/contracts';
import { z } from 'zod';

const storedAssignments = z.array(scheduleAssignmentV1);
const storedStatus = z.enum(['PENDING', 'APPLIED', 'REFUSED', 'OUTDATED']);

/** Propositions d'un assistant dans `scheduling.adjustment_proposals`. */
@Injectable()
export class PrismaAdjustmentProposals implements AdjustmentProposals {
  constructor(private readonly database: Database) {}

  async find(organizationId: string, proposalId: string): Promise<AdjustmentProposal | undefined> {
    const record = await this.database.client.adjustmentProposal.findFirst({
      where: { id: proposalId, organizationId },
    });
    return record === null ? undefined : toAdjustmentProposal(record);
  }

  async listOpen(week: ProposalWeek): Promise<AdjustmentProposal[]> {
    const records = await this.database.client.adjustmentProposal.findMany({
      where: { ...inWeek(week), closedAt: null },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    return records.map(toAdjustmentProposal);
  }

  async listRecent(week: ProposalWeek, limit: number): Promise<AdjustmentProposal[]> {
    const records = await this.database.client.adjustmentProposal.findMany({
      where: inWeek(week),
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit,
    });
    return records.map(toAdjustmentProposal);
  }

  add(proposal: AdjustmentProposal, maxPending: number): Promise<boolean> {
    return this.database.transaction(async (transaction) => {
      await lockGeneration(transaction, proposal);
      const pending = await transaction.adjustmentProposal.count({
        where: { ...inWeek(proposal), status: 'PENDING' },
      });
      if (pending >= maxPending) {
        return false;
      }
      await transaction.adjustmentProposal.create({ data: toRecord(proposal) });
      return true;
    });
  }

  async save({ id, organizationId, status, closedAt }: AdjustmentProposal): Promise<void> {
    await this.database.client.adjustmentProposal.updateMany({
      where: { id, organizationId, closedAt: null },
      data: { status, closedAt: closedAt === undefined ? null : instantToDate(closedAt) },
    });
  }
}

/** Fait attendre tout autre ajout sur ce planning jusqu'à la fin de la transaction. */
async function lockGeneration(
  transaction: DatabaseClient,
  { generationId, organizationId }: AdjustmentProposal,
): Promise<void> {
  await transaction.$queryRaw`
    SELECT id FROM scheduling.schedule_generations
    WHERE id = ${generationId}::uuid AND organization_id = ${organizationId}::uuid
    FOR NO KEY UPDATE
  `;
}

function inWeek({ organizationId, siteId, weekStartsOn }: ProposalWeek) {
  return { organizationId, siteId, weekStartsOn: plainDateToDate(weekStartsOn) };
}

function toRecord(proposal: AdjustmentProposal): Prisma.AdjustmentProposalUncheckedCreateInput {
  return {
    ...inWeek(proposal),
    id: proposal.id,
    generationId: proposal.generationId,
    adjustment: proposal.adjustment,
    startingAssignments: [...proposal.startingAssignments],
    status: proposal.status,
    createdAt: instantToDate(proposal.createdAt),
  };
}

function toAdjustmentProposal(record: Prisma.AdjustmentProposalModel): AdjustmentProposal {
  return {
    id: record.id,
    organizationId: record.organizationId,
    siteId: record.siteId,
    weekStartsOn: dateToPlainDate(record.weekStartsOn),
    generationId: record.generationId,
    adjustment: scheduleAdjustmentV1.parse(record.adjustment),
    startingAssignments: storedAssignments.parse(record.startingAssignments),
    status: storedStatus.parse(record.status),
    createdAt: dateToInstant(record.createdAt),
    closedAt: record.closedAt === null ? undefined : dateToInstant(record.closedAt),
  };
}
