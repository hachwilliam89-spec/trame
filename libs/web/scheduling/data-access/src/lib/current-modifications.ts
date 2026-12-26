import type { ScheduleGenerationV1 } from '@trame/shared/contracts/scheduling';
import { absenceModifications } from './absence-modifications';
import { scenarioModifications } from './scenario-modifications';
import type { AnyModification, ScenarioState } from './scenario-state';
import { slotModifications } from './slot-modifications';

/** Les quatre tables du scénario, telles qu'elles sont enregistrées. */
export type ScenarioTables = Pick<ScenarioState, 'needs' | 'rules' | 'absences' | 'slots'>;

/** Ce que le prochain calcul lira de différent du planning affiché (US-094). */
export function currentModifications(
  schedule: ScheduleGenerationV1 | null,
  tables: ScenarioTables,
): AnyModification[] {
  const needs = tables.needs();
  const rules = tables.rules();
  const absences = tables.absences();
  const slots = tables.slots();
  if (schedule === null || !needs || !rules || !absences || !slots) return [];
  return [
    ...absenceModifications(schedule, absences.items()),
    ...scenarioModifications(schedule.problem, needs.saved(), rules.saved()),
    ...slotModifications(schedule.problem, slots.items()),
  ];
}
