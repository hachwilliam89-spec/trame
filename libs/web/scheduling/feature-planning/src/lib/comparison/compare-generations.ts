import type { ScheduleGenerationV1 } from '@trame/shared/contracts/scheduling';
import { comparisonGap, type PlanningCatalog } from '@trame/web/scheduling/data-access';
import { isoWeekNumber } from '../calendar';
import { solveDurationLabel } from '../week-summary';
import { assignmentChanges, type AssignmentChanges } from './assignment-changes';
import {
  UNKNOWN_EXPLANATION,
  calculationProof,
  calculationTimeLabel,
  type CalculationProof,
} from './calculation-proof';
import { unchangedAssignmentsFact } from './change-facts';
import { inputChanges, type InputChanges } from './changed-inputs';
import { comparisonSummary, type ComparisonSummary } from './comparison-summary';
import {
  changedPositions,
  coverageWeek,
  remainingShortfalls,
  slotShortfalls,
  type CoverageDay,
  type PositionCoverage,
  type SlotShortfall,
} from './coverage-changes';
import { generationPair, type GenerationPair } from './generation-pair';
import { hoursChanges, type HoursChange } from './hours-changes';

/** La preuve de chaque calcul, côte à côte. */
export interface ProofColumns {
  before: CalculationProof;
  after: CalculationProof;
}

/** Deux semaines ou deux sites : rien ne se compare, l'écran propose la semaine d'après. */
export interface RefusedComparison {
  kind: 'refused';
  /** `Ces deux calculs ne portent pas sur la même semaine`. */
  reason: string;
  /** `L’un porte sur la semaine 50, l’autre sur la semaine 51. Seuls deux calculs…`. */
  detail: string;
  /** `Ouvrir le planning de la semaine 51`. */
  openLabel: string;
  siteId: string;
  weekStartsOn: string;
}

/**
 * Un calcul sans planning : son verdict d'abord, puis les données modifiées et la preuve. Ni
 * chiffre de couverture, ni cause avancée.
 */
export interface ComparisonWithoutPlanning {
  kind: 'withoutPlanning';
  /** `Calcul de 14 h 25 : aucun planning ne respecte…`, celui d'après d'abord. */
  verdicts: string[];
  /** `Le planning d’avant, calculé à 14 h 02, reste affiché.` ; `undefined` s'il n'en a pas. */
  keptPlanning: string | undefined;
  inputs: InputChanges;
  proof: ProofColumns;
}

/** Deux plannings : tout ce que la comparaison met en regard (US-095). */
export interface PlanningComparison {
  kind: 'compared';
  summary: ComparisonSummary;
  assignments: AssignmentChanges;
  /** `Aucune affectation ne change`, avec sa précision ; `undefined` si une affectation change. */
  unchangedAssignments: string | undefined;
  /** Les postes dont la couverture change, case par case. */
  coverage: PositionCoverage[];
  coverageWeek: CoverageDay[];
  /** Les places encore non pourvues, par créneau : nouvelles ou déjà présentes. */
  shortfalls: SlotShortfall[];
  inputs: InputChanges;
  hours: HoursChange[];
  proof: ProofColumns;
}

export type GenerationComparison =
  RefusedComparison | ComparisonWithoutPlanning | PlanningComparison;

const REFUSAL_REASONS = {
  site: 'Ces deux calculs ne portent pas sur le même site',
  week: 'Ces deux calculs ne portent pas sur la même semaine',
};

const COMPARABLE_ONLY = 'Seuls deux calculs de la même semaine et du même site se comparent.';

/**
 * Le point d'entrée de la comparaison : deux générations de la même semaine et du même site, lues
 * dans leurs seuls instantanés. Du site, seuls les noms viennent du catalogue.
 */
export function compareGenerations(
  before: ScheduleGenerationV1,
  after: ScheduleGenerationV1,
  catalog: PlanningCatalog,
): GenerationComparison {
  const refusal = comparisonRefusal(before, after);
  if (refusal !== undefined) return refusal;
  const pair = generationPair(before, after, catalog);
  const proof = {
    before: calculationProof(pair, 'before'),
    after: calculationProof(pair, 'after'),
  };
  if (!hasPlanning(before) || !hasPlanning(after)) return withoutPlanning(pair, proof);
  const assignments = assignmentChanges(pair);
  return {
    kind: 'compared',
    summary: comparisonSummary(pair, assignments),
    assignments,
    unchangedAssignments: unchangedAssignmentsFact(pair, assignments),
    coverage: changedPositions(pair),
    coverageWeek: coverageWeek(pair),
    shortfalls: slotShortfalls(remainingShortfalls(pair)),
    inputs: inputChanges(pair),
    hours: hoursChanges(pair),
    proof,
  };
}

/**
 * Les cases de deux sites ou de deux semaines ne se correspondent pas. Le refus se lit sans le
 * catalogue : l'écran l'affiche avant d'en charger les noms.
 */
export function comparisonRefusal(
  before: ScheduleGenerationV1,
  after: ScheduleGenerationV1,
): RefusedComparison | undefined {
  const gap = comparisonGap(before, after);
  if (gap === undefined) return undefined;
  const afterWeek = isoWeekNumber(after.weekStartsOn);
  const detail =
    gap === 'week'
      ? `L’un porte sur la semaine ${isoWeekNumber(before.weekStartsOn)}, l’autre sur la semaine ${afterWeek}. ${COMPARABLE_ONLY}`
      : COMPARABLE_ONLY;
  return {
    kind: 'refused',
    reason: REFUSAL_REASONS[gap],
    detail,
    openLabel: `Ouvrir le planning de la semaine ${afterWeek}`,
    siteId: after.siteId,
    weekStartsOn: after.weekStartsOn,
  };
}

/**
 * Un planning n'existe qu'à l'issue OPTIMAL ou FEASIBLE, comme sur l'écran Planning : celui d'un
 * calcul annulé n'est pas affiché (ADR-0020).
 */
export function hasPlanning(generation: ScheduleGenerationV1): boolean {
  const status = generation.outcome?.result.status;
  return status === 'OPTIMAL' || status === 'FEASIBLE';
}

function withoutPlanning(pair: GenerationPair, proof: ProofColumns): ComparisonWithoutPlanning {
  const before = pair.before.generation;
  const after = pair.after.generation;
  const verdicts: string[] = [];
  if (!hasPlanning(after)) verdicts.push(verdictSentence(after, proof.after));
  if (!hasPlanning(before)) verdicts.push(verdictSentence(before, proof.before));
  const keptPlanning = hasPlanning(before)
    ? `Le planning d’avant, calculé à ${calculationTimeLabel(before)}, reste affiché.`
    : undefined;
  return { kind: 'withoutPlanning', verdicts, keptPlanning, inputs: inputChanges(pair), proof };
}

/**
 * Le verdict d'un calcul sans planning, en tête de l'écran : ce que le moteur a prouvé, sans
 * avancer de cause (#124).
 */
function verdictSentence(generation: ScheduleGenerationV1, proof: CalculationProof): string {
  const time = calculationTimeLabel(generation);
  switch (generation.outcome?.result.status) {
    case 'INFEASIBLE':
      return `Calcul de ${time} : aucun planning ne respecte les règles vérifiées avec ces données. Terminé en ${proof.durationLabel}.`;
    case 'UNKNOWN': {
      const limit = solveDurationLabel(generation.parameters.timeLimitSeconds);
      return `Calcul de ${time} : délai atteint sans solution. En ${limit}, ${UNKNOWN_EXPLANATION}.`;
    }
    case 'CANCELLED':
      return `Calcul annulé à ${time}.`;
    default: {
      const scope = proof.scope.charAt(0).toLocaleLowerCase('fr') + proof.scope.slice(1);
      return `Calcul de ${time} : ${scope}.`;
    }
  }
}
