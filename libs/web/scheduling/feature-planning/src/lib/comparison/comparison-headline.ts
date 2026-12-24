import type { ChangedInput } from './changed-inputs';
import type { PlanningComparison } from './compare-generations';
import type { AssignmentCounts } from './comparison-summary';
import type { PositionCoverage } from './coverage-changes';

/** Une phrase sur les entrées, puis une observation sur les plannings. */
export function comparisonHeadline(comparison: PlanningComparison): string {
  const data = inputSentence(comparison.inputs.items);
  const [position] = comparison.coverage;
  const effect =
    position !== undefined && comparison.coverage.length === 1
      ? positionEffect(position)
      : assignmentEffect(comparison.summary.assignments);
  const unchanged =
    comparison.unchangedAssignments !== undefined &&
    position !== undefined &&
    comparison.coverage.length === 1;
  return [data, unchanged ? 'Aucune affectation ne change.' : undefined, effect]
    .filter((sentence) => sentence !== undefined)
    .join(' ');
}

function inputSentence(items: readonly ChangedInput[]): string {
  const [input] = items;
  if (input === undefined) return 'Mêmes données pour les deux calculs.';
  if (items.length > 1) return 'Plusieurs données ont changé.';
  return input.headline ?? `${input.title} : ${input.subject}, ${input.change}.`;
}

function positionEffect(position: PositionCoverage): string {
  const { before, after, slotLabel, positionName } = position;
  if (
    before.assigned < before.required &&
    after.assigned === after.required &&
    after.required > 0
  ) {
    const places =
      after.required === 1
        ? 'La place est désormais pourvue'
        : `Les ${after.required} places sont désormais pourvues`;
    return `${places} (${slotLabel.toLocaleLowerCase('fr')}, poste ${positionName}).`;
  }
  return `${slotLabel}, poste ${positionName} : ${before.assigned} sur ${before.required} avant, ${after.assigned} sur ${after.required} après.`;
}

function assignmentEffect(counts: AssignmentCounts): string {
  const changes = [
    { count: counts.removed, verb: 'retirée' },
    { count: counts.added, verb: 'ajoutée' },
    { count: counts.moved, verb: 'déplacée' },
  ].filter((change) => change.count > 0);
  const [only] = changes;
  if (only === undefined) return 'Aucune affectation ne change.';
  if (changes.length === 1) {
    if (only.count === 1) return `Une affectation est ${only.verb}.`;
    return `${only.count} affectations sont ${only.verb}s.`;
  }
  const labels = changes.map(({ count, verb }) => `${count} ${verb}${count > 1 ? 's' : ''}`);
  return `Les affectations changent : ${labels.join(', ')}.`;
}
