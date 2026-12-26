import { z } from 'zod';
import { schedulingProblemV1, schedulingRuleIdV1 } from './scheduling-problem.v1';

/**
 * Vérification d'ajustements à la main par la PE (US-070, ADR-0005 et ADR-0044). Rien n'est
 * enregistré : le moteur juge chaque ajustement séparément, sur le même planning de départ.
 */

/** Une demande couvre tous les remplaçants possibles d'un créneau, sans un appel par personne. */
export const MAX_ADJUSTMENTS_PER_CHECK = 100;
const MAX_CHANGES_PER_ADJUSTMENT = 10;

/** Un salarié sur un créneau, désignés par leurs identifiants dans le problème. */
export const scheduleAssignmentV1 = z.object({
  shiftId: z.string().min(1).max(100),
  employeeId: z.uuid(),
});

/**
 * Affectations retirées et ajoutées d'un seul coup : donner, échanger, déplacer, retirer ou
 * affecter un créneau. Un échange est ainsi jugé en une fois pour les deux personnes.
 */
export const scheduleAdjustmentV1 = z.object({
  removed: z.array(scheduleAssignmentV1).max(MAX_CHANGES_PER_ADJUSTMENT),
  added: z.array(scheduleAssignmentV1).max(MAX_CHANGES_PER_ADJUSTMENT),
});

const adjustmentsV1 = z.array(scheduleAdjustmentV1).min(1).max(MAX_ADJUSTMENTS_PER_CHECK);

/** Corps de `POST /api/v1/schedule-generations/{id}/adjustment-checks`. */
export const checkAdjustmentsRequestV1 = z.strictObject({ adjustments: adjustmentsV1 });

/** Corps de `POST /adjustment-checks` du moteur : il est sans état, l'API lui envoie tout. */
export const engineAdjustmentCheckRequestV1 = z.object({
  problem: schedulingProblemV1,
  assignments: z.array(scheduleAssignmentV1).max(10_000),
  adjustments: adjustmentsV1,
});

/** Une règle enfreinte par une personne concernée, avec les faits que l'écran cite. */
export const adjustmentViolationV1 = z.object({
  ruleId: schedulingRuleIdV1,
  employeeId: z.uuid(),
  shiftIds: z.array(z.string().min(1).max(100)),
  /**
   * Faux pour des heures sous le minimum du contrat : l'ajustement reste possible, et ces heures
   * sont « à compléter ». Le moteur le décide, jamais l'API ni l'écran.
   */
  blocking: z.boolean(),
  /** Repos ou durée constatés, et la limite franchie. `null` : règle sans mesure. */
  measure: z.object({ measuredMinutes: z.int().min(0), limitMinutes: z.int().min(0) }).nullable(),
  /** Compétences manquantes, pour `HABILITATION_REQUISE` ; vide pour les autres règles. */
  missingSkills: z.array(
    z.object({
      skillId: z.uuid(),
      /** Dernier jour où elle était valide. `null` : jamais détenue. */
      expiredOn: z.iso.date().nullable(),
    }),
  ),
});

export const adjustmentCheckV1 = z.object({
  /** Verdict de la PE sur les personnes concernées, minimum du contrat compris. */
  verdict: z.enum(['FEASIBLE', 'INFEASIBLE']),
  /** Vrai si aucune règle enfreinte n'est bloquante. */
  accepted: z.boolean(),
  violations: z.array(adjustmentViolationV1),
  /** Créneaux touchés, tels qu'ils seraient couverts après l'ajustement. */
  coverage: z.array(
    z.object({
      shiftId: z.string().min(1).max(100),
      requiredCount: z.int().min(1).max(999),
      assignedCount: z.int().min(0).max(999),
    }),
  ),
});

/** Réponse du moteur, puis de l'API : un résultat par ajustement, dans l'ordre de la demande. */
export const adjustmentChecksV1 = z.object({ checks: z.array(adjustmentCheckV1).min(1) });

export type ScheduleAssignmentV1 = z.infer<typeof scheduleAssignmentV1>;
export type ScheduleAdjustmentV1 = z.infer<typeof scheduleAdjustmentV1>;
export type CheckAdjustmentsRequestV1 = z.infer<typeof checkAdjustmentsRequestV1>;
export type EngineAdjustmentCheckRequestV1 = z.infer<typeof engineAdjustmentCheckRequestV1>;
export type AdjustmentViolationV1 = z.infer<typeof adjustmentViolationV1>;
export type AdjustmentCheckV1 = z.infer<typeof adjustmentCheckV1>;
export type AdjustmentChecksV1 = z.infer<typeof adjustmentChecksV1>;
