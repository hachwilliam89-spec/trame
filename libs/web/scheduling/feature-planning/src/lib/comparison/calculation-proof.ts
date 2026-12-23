import type { ScheduleGenerationV1 } from '@trame/shared/contracts/scheduling';
import { attemptTimeLabel, durationLabel, localTimeLabel } from '../calendar';
import { ruleView, type CheckedRuleView } from '../rules-view';
import { solveDurationLabel } from '../week-summary';
import { ruleChanges } from './changed-inputs';
import { exclusionReasonLabel } from './changed-people';
import type { GenerationPair, PairedGeneration } from './generation-pair';

type Side = 'before' | 'after';
type GenerationStatus = ScheduleGenerationV1['status'];
type Warning = NonNullable<ScheduleGenerationV1['warnings']>[number];

/** Une règle vérifiée par le calcul, marquée quand sa valeur diffère de l'autre calcul. */
export interface ProofRule extends CheckedRuleView {
  changed: boolean;
}

/** Ce qu'un calcul prouve, et comment il a été mené : une colonne par génération (US-095). */
export interface CalculationProof {
  /** `OPTIMAL`, `FEASIBLE`… ; l'état du traitement tant que le moteur n'a pas répondu. */
  status: string;
  /** Le résultat en clair, sous les chiffres : `Meilleur résultat possible : …`. */
  verdict: string;
  /** Ce que le statut garantit, et rien de plus. */
  scope: string;
  /** `1,8 s` ; vide sans réponse du moteur. */
  durationLabel: string;
  /** `jeudi 10 décembre à 14 h 02`. */
  finishedLabel: string;
  /** `Calcul complet`, `Au plus près du planning de 14 h 02`. */
  modeLabel: string;
  rules: ProofRule[];
  /** Les faits relevés au lancement (US-094). */
  warnings: string[];
  /** `Julien Faure : durée d’absence à définir`. */
  excluded: string[];
  /** Les huit premiers caractères de l'identifiant. */
  shortId: string;
}

const SHORT_ID_LENGTH = 8;

/** UNKNOWN ne prouve rien : ni planning trouvé, ni impossibilité (ADR-0020). */
export const UNKNOWN_EXPLANATION =
  'le moteur n’a ni trouvé de planning, ni prouvé qu’il n’en existe pas';

/** L'objectif du moteur (`model.py`) : pourvoir le plus de places sous les règles vérifiées. */
const OPTIMAL_SCOPE = 'Aucun planning qui respecte les règles vérifiées ne pourvoit plus de places';

/** Sans réponse du moteur, les phrases de l'écran Planning (`planning-status.ts`). */
const UNANSWERED_SCOPES: Record<GenerationStatus, string> = {
  QUEUED: 'Calcul demandé',
  RUNNING: 'Calcul en cours',
  SUCCEEDED: 'Le résultat du calcul est indisponible',
  FAILED: 'Le calcul n’a pas pu aboutir',
};

export function calculationProof(pair: GenerationPair, side: Side): CalculationProof {
  const paired = pair[side];
  const generation = paired.generation;
  const outcome = generation.outcome;
  const scope = scopeOf(pair, generation);
  const rules = proofRules(pair, generation);
  return {
    status: outcome?.result.status ?? generation.status,
    verdict: verdictOf(generation, scope, rules.length),
    scope,
    durationLabel: outcome === undefined ? '' : solveDurationLabel(outcome.solveSeconds),
    finishedLabel: attemptTimeLabel(finishedAtOf(generation), generation.problem.timeZone),
    modeLabel: modeLabelOf(pair, generation),
    rules,
    warnings: warningLabels(paired),
    excluded: generation.excludedEmployees.map(
      (excluded) =>
        `${pair.nameOf(excluded.employeeId)} : ${exclusionReasonLabel(excluded.reason)}`,
    ),
    shortId: generation.id.slice(0, SHORT_ID_LENGTH),
  };
}

/** `14 h 25` : l'heure de fin du calcul, ou de sa demande tant qu'il n'est pas fini. */
export function calculationTimeLabel(generation: ScheduleGenerationV1): string {
  return localTimeLabel(finishedAtOf(generation), generation.problem.timeZone);
}

/** La portée du statut (#124, §7) : ce que le moteur garantit, ou ce qu'il n'a pas trouvé. */
function scopeOf(pair: GenerationPair, generation: ScheduleGenerationV1): string {
  const result = generation.outcome?.result;
  if (result === undefined) return UNANSWERED_SCOPES[generation.status];
  const limit = solveDurationLabel(generation.parameters.timeLimitSeconds);
  switch (result.status) {
    case 'OPTIMAL':
      return optimalScope(pair, generation);
    case 'FEASIBLE':
      return `Planning trouvé, un meilleur peut exister : la limite de ${limit} a été atteinte avant la preuve`;
    case 'INFEASIBLE':
      return 'Aucun planning ne respecte les règles vérifiées avec ces données';
    case 'UNKNOWN':
      return `Délai atteint sans solution : en ${limit}, ${UNKNOWN_EXPLANATION}`;
    case 'CANCELLED':
      return 'Le calcul a été annulé';
  }
}

/**
 * Au plus près d'une référence, le moteur garde ensuite le plus d'affectations de celle-ci, à
 * couverture égale (US-065).
 */
function optimalScope(pair: GenerationPair, generation: ScheduleGenerationV1): string {
  const reference = referenceLabel(pair, generation);
  if (reference === undefined) return OPTIMAL_SCOPE;
  return `${OPTIMAL_SCOPE} ; au plus près ${reference}, aucun n’en change moins à couverture égale`;
}

/** Sous les chiffres : `Meilleur résultat possible : c’est le maximum avec les 7 règles`. */
function verdictOf(generation: ScheduleGenerationV1, scope: string, ruleCount: number): string {
  if (generation.outcome?.result.status !== 'OPTIMAL') return scope;
  const rules = ruleCount === 1 ? 'la règle vérifiée' : `les ${ruleCount} règles`;
  return `Meilleur résultat possible : c’est le maximum avec ${rules}`;
}

function modeLabelOf(pair: GenerationPair, generation: ScheduleGenerationV1): string {
  const reference = referenceLabel(pair, generation);
  if (reference === undefined) return 'Calcul complet';
  return `Au plus près ${reference}`;
}

/**
 * `du planning de 14 h 02` quand la référence est l'autre génération comparée ; `undefined` pour
 * un calcul complet.
 */
function referenceLabel(
  pair: GenerationPair,
  generation: ScheduleGenerationV1,
): string | undefined {
  const referenceId = generation.referenceGenerationId;
  if (referenceId === undefined) return undefined;
  const reference = [pair.before.generation, pair.after.generation].find(
    (candidate) => candidate.id === referenceId,
  );
  if (reference === undefined) return 'de son planning de référence';
  return `du planning de ${calculationTimeLabel(reference)}`;
}

/** Les règles que le moteur a vérifiées, avec leurs valeurs ; aucune sans réponse du moteur. */
function proofRules(pair: GenerationPair, generation: ScheduleGenerationV1): ProofRule[] {
  const checked = generation.outcome?.checkedRules ?? [];
  const changed = new Set(ruleChanges(pair).map((change) => change.id));
  const rules: ProofRule[] = [];
  for (const rule of generation.problem.rules) {
    if (checked.includes(rule.id)) rules.push({ ...ruleView(rule), changed: changed.has(rule.id) });
  }
  return rules;
}

/** Les avertissements d'un même créneau type, avec les jours où il revient. */
interface SlotWarnings {
  slotLabel: string;
  warning: Warning;
  dates: Set<string>;
}

/**
 * Un avertissement par créneau type : un créneau trop long l'est chaque jour, pour chaque poste.
 * Les durées entrent dans la clé, car un changement d'heure peut allonger une seule nuit.
 */
function warningLabels(side: PairedGeneration): string[] {
  const slots = new Map<string, SlotWarnings>();
  for (const warning of side.generation.warnings ?? []) {
    const planned = side.facts.shifts.find((candidate) => candidate.shift.id === warning.shiftId);
    const slotId = planned?.shift.shiftTemplateId ?? warning.shiftId;
    const key = `${slotId}/${warning.effectiveMinutes}/${warning.maximumMinutes}`;
    const slot = slots.get(key) ?? {
      slotLabel: planned?.kind.label ?? 'Un créneau',
      warning,
      dates: new Set<string>(),
    };
    slot.dates.add(planned?.shift.date ?? warning.shiftId);
    slots.set(key, slot);
  }
  return Array.from(slots.values(), slotWarningLabel);
}

/** `Matin : 8 h effectives pour 7 h au plus par jour, personne ne peut tenir ce créneau (2 jours)`. */
function slotWarningLabel(slot: SlotWarnings): string {
  const effective = durationLabel(slot.warning.effectiveMinutes);
  const maximum = durationLabel(slot.warning.maximumMinutes);
  const days = slot.dates.size === 1 ? '1 jour' : `${slot.dates.size} jours`;
  return `${slot.slotLabel} : ${effective} effectives pour ${maximum} au plus par jour, personne ne peut tenir ce créneau (${days})`;
}

function finishedAtOf(generation: ScheduleGenerationV1): string {
  return generation.finishedAt ?? generation.createdAt;
}
