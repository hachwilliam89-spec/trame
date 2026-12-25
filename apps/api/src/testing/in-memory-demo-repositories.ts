import { InMemoryWeeklyCoverageRepository } from '@trame/api/demand/application/testing';
import {
  InMemoryPositionRepository,
  InMemoryShiftTemplateRepository,
  InMemorySiteRepository,
  InMemorySkillRepository,
} from '@trame/api/organization/application/testing';
import { InMemorySiteRuleParametersRepository } from '@trame/api/rules/application/testing';
import { InMemoryScheduleGenerations } from '@trame/api/scheduling/application/testing';
import {
  InMemoryAbsenceRepository,
  InMemoryAbsenceWeekReferenceRepository,
  InMemoryContractRepository,
  InMemoryEmployeeRepository,
  InMemoryWeekAbsencesSnapshotReader,
} from '@trame/api/staff/application/testing';
import type { DemoPreparationRepositories } from '../app/demo/demo-planning-steps';

/** Doublure de test : les dépôts d'une préparation, en mémoire. */
export function inMemoryDemoRepositories(
  generations = new InMemoryScheduleGenerations(),
): DemoPreparationRepositories {
  const employees = new InMemoryEmployeeRepository();
  const references = new InMemoryAbsenceWeekReferenceRepository(employees);
  const absences = new InMemoryAbsenceRepository(employees, references);
  return {
    sites: new InMemorySiteRepository(),
    skills: new InMemorySkillRepository(),
    positions: new InMemoryPositionRepository(),
    shiftTemplates: new InMemoryShiftTemplateRepository(),
    employees,
    contracts: new InMemoryContractRepository(),
    coverages: new InMemoryWeeklyCoverageRepository(),
    ruleParameters: new InMemorySiteRuleParametersRepository(),
    absences,
    absenceReferences: references,
    weekAbsences: new InMemoryWeekAbsencesSnapshotReader(absences, references),
    generations,
  };
}
