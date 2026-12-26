import type {
  AdjustmentViolationV1,
  ScheduleAdjustmentV1,
  ScheduleAssignmentV1,
} from '@trame/shared/contracts';
import {
  type Schedule,
  type ScheduleGeneration,
  scheduleOf,
} from '../generation/schedule-generation';

/** Au-delà, le brouillon refuse : ses ajustements sont relus et réécrits ensemble. */
export const MAX_DRAFT_ADJUSTMENTS = 500;

export class NoAdjustmentToUndoError extends Error {
  constructor() {
    super('Il n’y a aucun ajustement à annuler.');
  }
}

export class NoAdjustmentToRedoError extends Error {
  constructor() {
    super('Il n’y a aucun ajustement à rétablir.');
  }
}

export class TooManyAdjustmentsError extends Error {
  constructor() {
    super(
      `Ce planning a déjà ${MAX_DRAFT_ADJUSTMENTS} ajustements. Relancez le calcul pour repartir d’un nouveau planning.`,
    );
  }
}

/** Un ajustement accepté, et les écarts non bloquants que le moteur a relevés en l'acceptant. */
export interface DraftAdjustment {
  readonly adjustment: ScheduleAdjustmentV1;
  readonly violations: readonly AdjustmentViolationV1[];
}

/**
 * Ajustements à la main d'un planning calculé (US-073). Le calcul n'est jamais modifié : le planning
 * affiché est celui de la génération, puis les `appliedCount` premiers ajustements. Annuler et
 * rétablir ne font que déplacer cette limite.
 */
export interface ScheduleDraft {
  readonly organizationId: string;
  /** Génération dont part le brouillon : sa version de référence. */
  readonly generationId: string;
  /** 0 : jamais modifié. Elle ne revient jamais en arrière, même après un abandon. */
  readonly version: number;
  /** Du plus ancien au plus récent, ajustements annulés compris. */
  readonly adjustments: readonly DraftAdjustment[];
  readonly appliedCount: number;
  readonly updatedAt: Temporal.Instant | undefined;
}

/** Le brouillon qu'ouvre une génération réussie, tant que personne ne l'a modifié. */
export function openDraft(generation: ScheduleGeneration): ScheduleDraft {
  return {
    organizationId: generation.organizationId,
    generationId: generation.id,
    version: 0,
    adjustments: [],
    appliedCount: 0,
    updatedAt: undefined,
  };
}

export function hasAdjustments(draft: ScheduleDraft): boolean {
  return draft.appliedCount > 0;
}

export function hasAdjustmentsToRedo(draft: ScheduleDraft): boolean {
  return draft.appliedCount < draft.adjustments.length;
}

/** Ajoute un ajustement accepté par le moteur. Ceux qui étaient annulés ne se rétablissent plus. */
export function recordAdjustment(
  draft: ScheduleDraft,
  adjustment: ScheduleAdjustmentV1,
  violations: readonly AdjustmentViolationV1[],
  now: Temporal.Instant,
): ScheduleDraft {
  if (draft.appliedCount >= MAX_DRAFT_ADJUSTMENTS) {
    throw new TooManyAdjustmentsError();
  }
  const adjustments = [...appliedAdjustments(draft), { adjustment, violations }];
  return nextVersion({ ...draft, adjustments, appliedCount: adjustments.length }, now);
}

export function undoAdjustment(draft: ScheduleDraft, now: Temporal.Instant): ScheduleDraft {
  if (!hasAdjustments(draft)) {
    throw new NoAdjustmentToUndoError();
  }
  return nextVersion({ ...draft, appliedCount: draft.appliedCount - 1 }, now);
}

export function redoAdjustment(draft: ScheduleDraft, now: Temporal.Instant): ScheduleDraft {
  if (!hasAdjustmentsToRedo(draft)) {
    throw new NoAdjustmentToRedoError();
  }
  return nextVersion({ ...draft, appliedCount: draft.appliedCount + 1 }, now);
}

/** Revient au planning calculé : aucun ajustement ne se rétablit ensuite. */
export function abandonAdjustments(draft: ScheduleDraft, now: Temporal.Instant): ScheduleDraft {
  if (draft.adjustments.length === 0) {
    return draft;
  }
  return nextVersion({ ...draft, adjustments: [], appliedCount: 0 }, now);
}

/** Le planning de la génération, une fois les ajustements appliqués. */
export function draftSchedule(generation: ScheduleGeneration, draft: ScheduleDraft): Schedule {
  let assignments = scheduleOf(generation)?.assignments ?? [];
  for (const { adjustment } of appliedAdjustments(draft)) {
    assignments = [
      ...assignments.filter((assignment) => !includesAssignment(adjustment.removed, assignment)),
      ...adjustment.added,
    ];
  }
  return { assignments, shortfalls: shortfallsOf(generation, assignments) };
}

/**
 * Écarts non bloquants du planning ajusté. Une règle juge un salarié à la fois (ADR-0044) : pour
 * chacun, seul compte le verdict du dernier ajustement qui l'a touché.
 */
export function draftViolations(draft: ScheduleDraft): AdjustmentViolationV1[] {
  let violations: AdjustmentViolationV1[] = [];
  for (const applied of appliedAdjustments(draft)) {
    const judgedEmployees = employeesTouchedBy(applied.adjustment);
    violations = [
      ...violations.filter((violation) => !judgedEmployees.has(violation.employeeId)),
      ...applied.violations,
    ];
  }
  return violations;
}

function nextVersion(draft: ScheduleDraft, now: Temporal.Instant): ScheduleDraft {
  return { ...draft, version: draft.version + 1, updatedAt: now };
}

/** Les ajustements en vigueur, sans ceux qui ont été annulés. */
export function appliedAdjustments(draft: ScheduleDraft): readonly DraftAdjustment[] {
  return draft.adjustments.slice(0, draft.appliedCount);
}

function employeesTouchedBy(adjustment: ScheduleAdjustmentV1): Set<string> {
  const changes = [...adjustment.removed, ...adjustment.added];
  return new Set(changes.map((assignment) => assignment.employeeId));
}

function includesAssignment(
  assignments: readonly ScheduleAssignmentV1[],
  searched: ScheduleAssignmentV1,
): boolean {
  return assignments.some(
    (assignment) =>
      assignment.shiftId === searched.shiftId && assignment.employeeId === searched.employeeId,
  );
}

/** Même forme que le résultat du moteur : seuls les créneaux incomplets y figurent. */
function shortfallsOf(
  generation: ScheduleGeneration,
  assignments: readonly ScheduleAssignmentV1[],
): Schedule['shortfalls'] {
  const shortfalls: Schedule['shortfalls'] = [];
  for (const shift of generation.problem.shifts) {
    const assignedCount = assignments.filter(({ shiftId }) => shiftId === shift.id).length;
    if (assignedCount < shift.requiredCount) {
      shortfalls.push({ shiftId: shift.id, requiredCount: shift.requiredCount, assignedCount });
    }
  }
  return shortfalls;
}
