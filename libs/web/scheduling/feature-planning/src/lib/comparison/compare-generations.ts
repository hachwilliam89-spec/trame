import type { ScheduleGenerationV1 } from '@trame/shared/contracts/scheduling';
import type { PlanningCatalog } from '@trame/web/scheduling/data-access';
import { assignmentChanges, type AssignmentChanges } from './assignment-changes';
import { calculationProof, calculationTimeLabel, type CalculationProof } from './calculation-proof';
import { unchangedAssignmentsFact } from './change-facts';
import { inputChanges, type InputChanges } from './changed-inputs';
import { comparisonSummary, type ComparisonSummary } from './comparison-summary';
import {
  changedPositions,
  remainingShortfalls,
  slotShortfalls,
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
  /** `Le planning d’avant, calculé à 14 h 02, reste affiché` ; `undefined` s'il n'en a pas. */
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
  /** Les places encore non pourvues, par créneau : nouvelles ou déjà présentes. */
  shortfalls: SlotShortfall[];
  inputs: InputChanges;
  hours: HoursChange[];
  proof: ProofColumns;
}

export type GenerationComparison =
  RefusedComparison | ComparisonWithoutPlanning | PlanningComparison;

/**
 * Le point d'entrée de la comparaison : deux générations de la même semaine et du même site, lues
 * dans leurs seuls instantanés. Du site, seuls les noms viennent du catalogue.
 */
export function compareGenerations(
  before: ScheduleGenerationV1,
  after: ScheduleGenerationV1,
  catalog: PlanningCatalog,
): GenerationComparison {
  const reason = refusalReason(before, after);
  if (reason !== undefined) {
    return { kind: 'refused', reason, siteId: after.siteId, weekStartsOn: after.weekStartsOn };
  }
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
    shortfalls: slotShortfalls(remainingShortfalls(pair)),
    inputs: inputChanges(pair),
    hours: hoursChanges(pair),
    proof,
  };
}

/** Les cases de deux sites ou de deux semaines ne se correspondent pas. */
function refusalReason(
  before: ScheduleGenerationV1,
  after: ScheduleGenerationV1,
): string | undefined {
  if (before.siteId !== after.siteId) return 'Ces deux calculs ne portent pas sur le même site';
  if (before.weekStartsOn !== after.weekStartsOn) {
    return 'Ces deux calculs ne portent pas sur la même semaine';
  }
  return undefined;
}

/**
 * Un planning n'existe qu'à l'issue OPTIMAL ou FEASIBLE, comme sur l'écran Planning : celui d'un
 * calcul annulé n'est pas affiché (ADR-0020).
 */
function hasPlanning(generation: ScheduleGenerationV1): boolean {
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
    ? `Le planning d’avant, calculé à ${calculationTimeLabel(before)}, reste affiché`
    : undefined;
  return { kind: 'withoutPlanning', verdicts, keptPlanning, inputs: inputChanges(pair), proof };
}

/** `Calcul de 14 h 25 : aucun planning ne respecte les règles vérifiées avec ces données`. */
function verdictSentence(generation: ScheduleGenerationV1, proof: CalculationProof): string {
  const scope = proof.scope.charAt(0).toLocaleLowerCase('fr') + proof.scope.slice(1);
  return `Calcul de ${calculationTimeLabel(generation)} : ${scope}`;
}
