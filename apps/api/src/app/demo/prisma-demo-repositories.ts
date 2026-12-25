import type { Database } from '@trame/api/database';
import { PrismaWeeklyCoverageRepository } from '@trame/api/demand/infrastructure';
import {
  PrismaPositionRepository,
  PrismaShiftTemplateRepository,
  PrismaSiteRepository,
  PrismaSkillRepository,
} from '@trame/api/organization/infrastructure';
import { PrismaSiteRuleParametersRepository } from '@trame/api/rules/infrastructure';
import { PrismaScheduleGenerations } from '@trame/api/scheduling/infrastructure';
import {
  PrismaAbsenceRepository,
  PrismaAbsenceWeekReferenceRepository,
  PrismaContractRepository,
  PrismaEmployeeRepository,
  PrismaWeekAbsencesSnapshotReader,
} from '@trame/api/staff/infrastructure';
import type { DemoPreparationRepositories } from './demo-planning-steps';

/** Les dépôts PostgreSQL, tous sur la même base : celle d'une unité de travail (ADR-0038). */
export function prismaDemoPreparationRepositories(database: Database): DemoPreparationRepositories {
  return {
    sites: new PrismaSiteRepository(database),
    skills: new PrismaSkillRepository(database),
    positions: new PrismaPositionRepository(database),
    shiftTemplates: new PrismaShiftTemplateRepository(database),
    employees: new PrismaEmployeeRepository(database),
    contracts: new PrismaContractRepository(database),
    coverages: new PrismaWeeklyCoverageRepository(database),
    ruleParameters: new PrismaSiteRuleParametersRepository(database),
    absences: new PrismaAbsenceRepository(database),
    absenceReferences: new PrismaAbsenceWeekReferenceRepository(database),
    weekAbsences: new PrismaWeekAbsencesSnapshotReader(database),
    generations: new PrismaScheduleGenerations(database),
  };
}
