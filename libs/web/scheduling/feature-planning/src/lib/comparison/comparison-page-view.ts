import type { ScheduleGenerationV1 } from '@trame/shared/contracts/scheduling';
import type { PlanningCatalog } from '@trame/web/scheduling/data-access';
import { isoWeekNumber, weekRangeLabel } from '../calendar';
import { calculationTimeLabel } from './calculation-proof';
import type { InputChanges } from './changed-inputs';
import { compareGenerations, hasPlanning } from './compare-generations';

/** Ce que l'en-tête dit des deux calculs : la semaine, puis ce que désignent « avant » et « après ». */
export interface ComparisonHeading {
  /** `Planning de la semaine 50`. */
  backLabel: string;
  backQuery: { site: string; semaine: string };
  /** `Semaine 50 · 7–13 décembre 2026 · Entrepôt de démonstration`. */
  eyebrow: string;
  /** `planning calculé à 14 h 02`. */
  beforeLabel: string;
  /** `nouveau calcul à 14 h 09, lancé au plus près du planning d’avant`. */
  afterLabel: string;
}

/** La page prête à afficher ; la 2b de US-095 y ajoutera le contenu des deux plannings. */
export interface ComparisonPageModel {
  heading: ComparisonHeading;
  /** Les verdicts des calculs sans planning, celui d'après d'abord. */
  verdicts: string[];
  keptPlanning: string | undefined;
  /** Seulement quand aucun planning n'est possible : Trame ne dit pas encore pourquoi. */
  blockingNote: string | undefined;
  /** Les avertissements du calcul d'après, relevés au lancement. */
  warnings: string[];
  inputs: InputChanges;
}

const BLOCKING_NOTE = 'Trame n’indique pas encore quelle donnée bloque.';

export function comparisonHeading(
  before: ScheduleGenerationV1,
  after: ScheduleGenerationV1,
  catalog: PlanningCatalog,
): ComparisonHeading {
  const week = isoWeekNumber(after.weekStartsOn);
  const beforeTime = calculationTimeLabel(before);
  const beforeLabel = hasPlanning(before)
    ? `planning calculé à ${beforeTime}`
    : `calcul de ${beforeTime}`;
  const nearest =
    after.referenceGenerationId === before.id ? ', lancé au plus près du planning d’avant' : '';
  return {
    backLabel: `Planning de la semaine ${week}`,
    backQuery: { site: after.siteId, semaine: after.weekStartsOn },
    eyebrow: `Semaine ${week} · ${weekRangeLabel(after.weekStartsOn)} · ${catalog.site.name}`,
    beforeLabel,
    afterLabel: `nouveau calcul à ${calculationTimeLabel(after)}${nearest}`,
  };
}

/** `undefined` pour deux calculs qui ne se comparent pas : leur refus a son propre écran. */
export function comparisonPageModel(
  before: ScheduleGenerationV1,
  after: ScheduleGenerationV1,
  catalog: PlanningCatalog,
): ComparisonPageModel | undefined {
  const comparison = compareGenerations(before, after, catalog);
  if (comparison.kind === 'refused') return undefined;
  const heading = comparisonHeading(before, after, catalog);
  if (comparison.kind === 'compared') {
    return {
      heading,
      verdicts: [],
      keptPlanning: undefined,
      blockingNote: undefined,
      warnings: [],
      inputs: comparison.inputs,
    };
  }
  const isInfeasible = after.outcome?.result.status === 'INFEASIBLE';
  return {
    heading,
    verdicts: comparison.verdicts,
    keptPlanning: comparison.keptPlanning,
    blockingNote: isInfeasible ? BLOCKING_NOTE : undefined,
    warnings: comparison.proof.after.warnings,
    inputs: comparison.inputs,
  };
}
