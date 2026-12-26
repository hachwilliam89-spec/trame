import type {
  GenerationAbsenceValuationV1,
  ScheduleFailureV1,
  ScheduleOutcomeV1,
  SchedulingProblemV1,
  SolveParametersV1,
} from '@trame/shared/contracts';

/** État du traitement ; l'issue du solveur (cinq issues, ADR-0020) est portée par `outcome`. */
export type ScheduleGenerationStatus = 'QUEUED' | 'RUNNING' | 'SUCCEEDED' | 'FAILED';

/**
 * `NO_CONTRACT_COVERING_WEEK` : aucun contrat ne couvre toute la semaine.
 * `ABSENCE_VALUATION_TO_DEFINE` : une absence attend sa valorisation (US-033).
 */
export type ExclusionReason = 'NO_CONTRACT_COVERING_WEEK' | 'ABSENCE_VALUATION_TO_DEFINE';

/** Salarié du site laissé hors du calcul, avec son motif. */
export interface ExcludedEmployee {
  readonly employeeId: string;
  readonly reason: ExclusionReason;
}

/**
 * Fait relevé à la composition, qui n'empêche pas le calcul (US-094).
 * `SHIFT_LONGER_THAN_DAILY_MAXIMUM` : le temps effectif du shift dépasse à lui seul la durée
 * quotidienne maximale du site ; le moteur ne peut l'affecter à personne.
 */
export interface GenerationWarning {
  readonly code: 'SHIFT_LONGER_THAN_DAILY_MAXIMUM';
  readonly shiftId: string;
  readonly effectiveMinutes: number;
  readonly maximumMinutes: number;
}

/** Génération du planning d'une semaine : l'instantané envoyé au moteur et son résultat. */
export interface ScheduleGeneration {
  readonly id: string;
  readonly organizationId: string;
  readonly siteId: string;
  readonly weekStartsOn: Temporal.PlainDate;
  readonly status: ScheduleGenerationStatus;
  /** Instantané figé au lancement : un besoin modifié ensuite ne change pas ce calcul. */
  readonly problem: SchedulingProblemV1;
  readonly parameters: SolveParametersV1;
  readonly excludedEmployees: readonly ExcludedEmployee[];
  /** Valorisations des absences au lancement : une durée changée ensuite n'y change rien. */
  readonly absenceValuations: readonly GenerationAbsenceValuationV1[];
  /** Faits relevés à la composition, gardés avec l'instantané. */
  readonly warnings: readonly GenerationWarning[];
  /** Génération dont le calcul garde le plus d'affectations (US-065). Absente : mode standard. */
  readonly referenceGenerationId?: string;
  readonly createdAt: Temporal.Instant;
  readonly outcome?: ScheduleOutcomeV1;
  readonly failure?: ScheduleFailureV1;
  readonly finishedAt?: Temporal.Instant;
}

/**
 * Paramètres de la démo : un worker et une graine fixe, sous la limite de 30 s du cadrage.
 * Le résultat stocké se restitue exactement ; un nouveau calcul coupé par la limite de temps
 * n'est pas garanti identique (ADR-0037).
 */
export const DEMO_SOLVE_PARAMETERS: SolveParametersV1 = {
  timeLimitSeconds: 30,
  workers: 1,
  seed: 0,
};

/** Issues qui proposent un planning exploitable (`CANCELLED`, hors jalon 1, n'en fait pas partie). */
export const SCHEDULE_STATUSES = ['OPTIMAL', 'FEASIBLE'] as const;

/** Un planning exploitable : la génération a abouti avec `OPTIMAL` ou `FEASIBLE`. */
export function hasSchedule(generation: ScheduleGeneration): boolean {
  if (generation.status !== 'SUCCEEDED' || generation.outcome === undefined) {
    return false;
  }
  const status: string = generation.outcome.result.status;
  return SCHEDULE_STATUSES.some((scheduleStatus) => scheduleStatus === status);
}

export type Schedule = NonNullable<ScheduleOutcomeV1['result']['schedule']>;

/** Le planning exploitable de la génération, ou `undefined` si elle n'en a pas. */
export function scheduleOf(generation: ScheduleGeneration): Schedule | undefined {
  if (!hasSchedule(generation)) {
    return undefined;
  }
  return generation.outcome?.result.schedule ?? undefined;
}

/** Même demande de lancement : même site et même semaine. */
export function isSameWeek(
  generation: ScheduleGeneration,
  siteId: string,
  weekStartsOn: Temporal.PlainDate,
): boolean {
  return generation.siteId === siteId && generation.weekStartsOn.equals(weekStartsOn);
}

/** État annoncé dans le flux de progression, sans le planning. */
export interface ProgressState {
  readonly status: 'RUNNING' | 'SUCCEEDED' | 'FAILED';
  readonly resultStatus?: ScheduleOutcomeV1['result']['status'];
  readonly failure?: ScheduleFailureV1;
}

/** `undefined` en attente : seul un rapport du moteur produit un événement. */
export function progressStateOf(generation: ScheduleGeneration): ProgressState | undefined {
  switch (generation.status) {
    case 'QUEUED':
      return undefined;
    case 'RUNNING':
      return { status: 'RUNNING' };
    case 'SUCCEEDED':
      return { status: 'SUCCEEDED', resultStatus: generation.outcome?.result.status };
    case 'FAILED':
      return { status: 'FAILED', failure: generation.failure };
  }
}
