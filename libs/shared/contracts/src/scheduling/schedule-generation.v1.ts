import * as z from 'zod';
import { scheduleFailureV1, scheduleOutcomeV1 } from './schedule-reported.v1';
import { solveParametersV1 } from './schedule-requested.v1';
import { schedulingProblemV1 } from './scheduling-problem.v1';

/**
 * Corps de `POST /api/v1/schedule-generations` : le site et le lundi de la semaine. Avec
 * `referenceGenerationId`, le calcul garde le plus d'affectations de cette génération (US-065).
 */
export const startScheduleGenerationRequestV1 = z.strictObject({
  siteId: z.uuid(),
  weekStartsOn: z.iso.date(),
  referenceGenerationId: z.uuid().optional(),
  /**
   * Le manager confirme l'abandon des ajustements faits à la main (US-073). Sans cette
   * confirmation, le calcul est refusé (409) si le planning affiché en porte.
   */
  abandonAdjustments: z.boolean().optional(),
});

export type StartScheduleGenerationRequestV1 = z.infer<typeof startScheduleGenerationRequestV1>;

/** État du traitement ; l'issue du solveur (cinq issues, ADR-0020) est portée par `outcome`. */
export const scheduleGenerationStatusV1 = z.enum(['QUEUED', 'RUNNING', 'SUCCEEDED', 'FAILED']);

/** Salarié du site laissé hors du calcul, avec le motif que l'écran explique. */
export const excludedEmployeeV1 = z.object({
  employeeId: z.uuid(),
  /**
   * `NO_CONTRACT_COVERING_WEEK` : aucun contrat ne couvre toute la semaine (décision du 16
   * novembre 2026). `ABSENCE_VALUATION_TO_DEFINE` : une absence de la semaine attend sa
   * valorisation ; son minimum n'est ni gardé entier ni levé en silence (US-033).
   */
  reason: z.enum(['NO_CONTRACT_COVERING_WEEK', 'ABSENCE_VALUATION_TO_DEFINE']),
});

/** Minutes d'absence qu'une génération a retranchées du minimum d'un salarié, et leur calcul. */
const absenceValuationBaseV1 = {
  employeeId: z.uuid(),
  absenceMinutes: z.int().min(0),
};

export const generationAbsenceValuationV1 = z.discriminatedUnion('method', [
  /** Heures du planning de référence couvertes par les absences. */
  z.object({
    ...absenceValuationBaseV1,
    method: z.literal('REFERENCE_PLANNING'),
    referenceGenerationId: z.uuid(),
  }),
  /** Convention de démonstration « parts égales sur les jours d'activité ». */
  z.object({
    ...absenceValuationBaseV1,
    method: z.literal('EQUAL_SHARE_OF_ACTIVITY_DAYS'),
    weeklyMinimumMinutes: z.int().min(0),
    activityDays: z.array(z.iso.date()).min(1).max(7),
    dailyShareMinutes: z.number().min(0),
  }),
]);

/**
 * Fait relevé à la composition, qui n'empêche pas le calcul (US-094).
 * `SHIFT_LONGER_THAN_DAILY_MAXIMUM` : le temps effectif du shift dépasse à lui seul la durée
 * quotidienne maximale du site ; le moteur ne peut l'affecter à personne.
 */
export const generationWarningV1 = z.object({
  code: z.literal('SHIFT_LONGER_THAN_DAILY_MAXIMUM'),
  shiftId: z.string().min(1),
  effectiveMinutes: z.int().min(0),
  maximumMinutes: z.int().min(0),
});

/**
 * Une génération et l'instantané qu'elle a calculé : créneaux, besoins, horaires, minutes
 * effectives, habilitations et volumes contractuels. Un besoin modifié après le calcul ne change
 * donc pas la couverture affichée d'un ancien planning. Les noms restent dans `staff` et
 * `organization` : aucune donnée nominative n'est copiée dans `scheduling`.
 */
export const scheduleGenerationV1 = z.object({
  id: z.uuid(),
  siteId: z.uuid(),
  weekStartsOn: z.iso.date(),
  status: scheduleGenerationStatusV1,
  problem: schedulingProblemV1,
  parameters: solveParametersV1,
  excludedEmployees: z.array(excludedEmployeeV1),
  /**
   * Valorisation des absences au lancement, pour chaque salarié absent dans la semaine (US-033).
   * Instantané : une durée changée ensuite ne modifie pas ce que la génération a utilisé.
   */
  absenceValuations: z.array(generationAbsenceValuationV1),
  /** Faits relevés au lancement (US-094). Absent dans un message antérieur : aucun. */
  warnings: z.array(generationWarningV1).optional(),
  /** Génération dont ce calcul a gardé le plus d'affectations (US-065). Absente : mode standard. */
  referenceGenerationId: z.uuid().optional(),
  createdAt: z.iso.datetime(),
  outcome: scheduleOutcomeV1.optional(),
  failure: scheduleFailureV1.optional(),
  finishedAt: z.iso.datetime().optional(),
});

export type GenerationAbsenceValuationV1 = z.infer<typeof generationAbsenceValuationV1>;
export type ScheduleGenerationV1 = z.infer<typeof scheduleGenerationV1>;

/** Paramètres de `GET /api/v1/schedule-generations` : le site et le lundi de la semaine. */
export const weekScheduleGenerationsQueryV1 = z.object({
  siteId: z.uuid(),
  weekStartsOn: z.iso.date(),
});

export type WeekScheduleGenerationsQueryV1 = z.infer<typeof weekScheduleGenerationsQueryV1>;

/** Les générations d'une semaine, retrouvées après un rechargement. */
export const weekScheduleGenerationsV1 = z.object({
  /** Dernière génération lancée, quel que soit son état. `null` : aucune. */
  latestAttempt: scheduleGenerationV1.nullable(),
  /**
   * Dernière génération terminée avec un planning (`OPTIMAL` ou `FEASIBLE`) : il reste affiché
   * pendant qu'un nouveau calcul tourne. `null` : aucune.
   */
  latestSchedule: scheduleGenerationV1.nullable(),
});

export type WeekScheduleGenerationsV1 = z.infer<typeof weekScheduleGenerationsV1>;

/**
 * Événement SSE `schedule-generation` : l'état atteint par la génération, sans le planning, qui se
 * lit ensuite par `GET /api/v1/schedule-generations/{id}`. Un message reste ainsi petit.
 */
export const scheduleGenerationProgressV1 = z.object({
  id: z.uuid(),
  generationId: z.uuid(),
  sequence: z.int().positive(),
  occurredAt: z.iso.datetime({ offset: true }),
  status: z.enum(['RUNNING', 'SUCCEEDED', 'FAILED']),
  /** Issue du solveur, pour `SUCCEEDED`. */
  resultStatus: z.enum(['OPTIMAL', 'FEASIBLE', 'INFEASIBLE', 'UNKNOWN', 'CANCELLED']).optional(),
  failure: scheduleFailureV1.optional(),
});

export type ScheduleGenerationProgressV1 = z.infer<typeof scheduleGenerationProgressV1>;
