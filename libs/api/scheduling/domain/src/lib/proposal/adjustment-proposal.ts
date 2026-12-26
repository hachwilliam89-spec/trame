import type { ScheduleAdjustmentV1, ScheduleAssignmentV1 } from '@trame/shared/contracts';

/** Au-delà, le visiteur n'aurait plus une liste à décider, mais une pile à vider. */
export const MAX_PENDING_PROPOSALS = 5;

export type AdjustmentProposalStatus = 'PENDING' | 'APPLIED' | 'REFUSED' | 'OUTDATED';

/**
 * Ajustement imaginé par un assistant, qui attend le choix d'une personne (ADR-0014, ADR-0046). Il
 * ne change jamais le planning de lui-même.
 */
export interface AdjustmentProposal {
  readonly id: string;
  readonly organizationId: string;
  readonly siteId: string;
  readonly weekStartsOn: Temporal.PlainDate;
  /** Génération du planning affiché au moment de la proposition. */
  readonly generationId: string;
  readonly adjustment: ScheduleAdjustmentV1;
  /** Qui tenait les créneaux touchés au moment de la proposition. */
  readonly startingAssignments: readonly ScheduleAssignmentV1[];
  readonly status: AdjustmentProposalStatus;
  readonly createdAt: Temporal.Instant;
  /** La personne ne la voit plus : elle l'a appliquée, refusée, ou retirée une fois dépassée. */
  readonly closedAt: Temporal.Instant | undefined;
}

export function applied(proposal: AdjustmentProposal, now: Temporal.Instant): AdjustmentProposal {
  return { ...proposal, status: 'APPLIED', closedAt: now };
}

/** Refuse une proposition en attente. Dépassée, elle le reste : elle est seulement retirée. */
export function dismissed(proposal: AdjustmentProposal, now: Temporal.Instant): AdjustmentProposal {
  if (proposal.closedAt !== undefined) {
    return proposal;
  }
  const status = proposal.status === 'PENDING' ? 'REFUSED' : proposal.status;
  return { ...proposal, status, closedAt: now };
}

/** Définitif : revenir en arrière dans le planning ne ranime pas une ancienne proposition. */
export function outdated(proposal: AdjustmentProposal): AdjustmentProposal {
  return { ...proposal, status: 'OUTDATED' };
}

/** Les affectations des créneaux que l'ajustement touche, dans un ordre stable. */
export function assignmentsTouchedBy(
  { removed, added }: ScheduleAdjustmentV1,
  assignments: readonly ScheduleAssignmentV1[],
): ScheduleAssignmentV1[] {
  const touchedShifts = new Set([...removed, ...added].map(({ shiftId }) => shiftId));
  return assignments
    .filter(({ shiftId }) => touchedShifts.has(shiftId))
    .sort((left, right) => keyOf(left).localeCompare(keyOf(right)));
}

/** Vrai si personne n'a changé sur les créneaux de la proposition. */
export function startsFrom(
  { adjustment, startingAssignments }: AdjustmentProposal,
  assignments: readonly ScheduleAssignmentV1[],
): boolean {
  return haveSameAssignments(startingAssignments, assignmentsTouchedBy(adjustment, assignments));
}

export function isSameAdjustment(left: ScheduleAdjustmentV1, right: ScheduleAdjustmentV1): boolean {
  return (
    haveSameAssignments(left.removed, right.removed) && haveSameAssignments(left.added, right.added)
  );
}

function haveSameAssignments(
  left: readonly ScheduleAssignmentV1[],
  right: readonly ScheduleAssignmentV1[],
): boolean {
  const expected = new Set(left.map(keyOf));
  return left.length === right.length && right.every((item) => expected.has(keyOf(item)));
}

function keyOf({ shiftId, employeeId }: ScheduleAssignmentV1): string {
  return `${shiftId}/${employeeId}`;
}
