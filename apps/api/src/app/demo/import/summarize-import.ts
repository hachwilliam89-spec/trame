import type { DemoScenarioImportCheckV1, DemoScenarioImportV1 } from '@trame/shared/contracts';
import { countRequiredPlaces } from './check-scenario-import';
import { comparableName, comparableNames } from './comparable-name';

/** Ce que le visiteur relit avant de confirmer un import valide. */
export function summarizeImport(scenario: DemoScenarioImportV1): DemoScenarioImportCheckV1 {
  return {
    summary: {
      employeeCount: scenario.employees.length,
      positionCount: scenario.positions.length,
      shiftTemplateCount: scenario.shiftTemplates.length,
      requiredPlaceCount: countRequiredPlaces(scenario),
    },
    warnings: findUnusedSkills(scenario),
  };
}

/** Une compétence détenue qu'aucun poste n'exige est souvent une faute de frappe. */
function findUnusedSkills({
  positions,
  qualifications,
}: DemoScenarioImportV1): DemoScenarioImportCheckV1['warnings'] {
  const requiredSkills = comparableNames(positions.flatMap(({ requiredSkills }) => requiredSkills));
  const warnings: DemoScenarioImportCheckV1['warnings'] = [];
  for (const [index, { skill }] of qualifications.entries()) {
    if (!requiredSkills.has(comparableName(skill))) {
      warnings.push({
        pointer: `#/qualifications/${String(index)}/skill`,
        detail: `Aucun poste n’exige la compétence « ${skill.trim()} ».`,
        code: 'unused_skill',
      });
    }
  }
  return warnings;
}
