import { coverageRows, coverageSummary } from '../coverage-view';
import { weekSummary } from '../week-summary';
import type { AssignmentChanges } from './assignment-changes';
import type { GenerationPair, PairedGeneration } from './generation-pair';

/** Les chiffres d'une semaine, calculés comme ceux de l'écran Planning. */
export interface WeekFigures {
  assignedPlaces: number;
  requiredPlaces: number;
  missingPlaces: number;
  /** `350 h`. */
  plannedHoursLabel: string;
}

export interface AssignmentCounts {
  removed: number;
  added: number;
  moved: number;
  unchanged: number;
}

/** Le résumé de la comparaison : les chiffres de la semaine avant → après. */
export interface ComparisonSummary {
  before: WeekFigures;
  after: WeekFigures;
  assignments: AssignmentCounts;
}

export function comparisonSummary(
  pair: GenerationPair,
  changes: AssignmentChanges,
): ComparisonSummary {
  return {
    before: weekFigures(pair.before),
    after: weekFigures(pair.after),
    assignments: {
      removed: changes.removedCount,
      added: changes.addedCount,
      moved: changes.movedCount,
      unchanged: changes.unchangedCount,
    },
  };
}

function weekFigures(side: PairedGeneration): WeekFigures {
  const rows = coverageRows(side.facts);
  const summary = weekSummary(side.generation, rows, coverageSummary(rows));
  return {
    assignedPlaces: summary.assignedPlaces,
    requiredPlaces: summary.requiredPlaces,
    missingPlaces: summary.missingPlaces,
    plannedHoursLabel: summary.plannedHoursLabel,
  };
}
