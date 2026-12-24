import { GetWeeklyCoverage } from '@trame/api/demand/application';
import {
  GetPosition,
  GetShiftTemplate,
  GetShiftTemplateDurations,
  GetSite,
  GetSkill,
} from '@trame/api/organization/application';
import {
  GetSiteRuleParameters,
  type SiteRuleParametersRepository,
} from '@trame/api/rules/application';
import {
  GetLatestWeekSchedule,
  type ScheduleGenerations,
  StartScheduleGeneration,
} from '@trame/api/scheduling/application';
import {
  AbsenceWeekReferenceFreezer,
  type AbsenceWeekReferenceRepository,
  ListContracts,
  ListEmployees,
  PendingWeekReferences,
  PrepareWeekAbsences,
  type WeekAbsencesSnapshotReader,
} from '@trame/api/staff/application';
import type { Clock } from '@trame/platform/clock';
import type { IdGenerator } from '@trame/platform/ids';
import { SiteCatalogAdapter as DemandSiteCatalogAdapter } from '../demand/site-catalog.adapter';
import { SiteCatalogAdapter as RulesSiteCatalogAdapter } from '../rules/site-catalog.adapter';
import { OrganizationPlanningReader } from '../scheduling/organization-planning.reader';
import { StaffPlanningReader } from '../scheduling/staff-planning.reader';
import { WeekPlanningAdapter } from '../scheduling/week-planning.adapter';
import { OrganizationCatalogAdapter } from '../staff/organization-catalog.adapter';
import { PlanningReferenceAdapter } from '../staff/planning-reference.adapter';
import {
  assembleDemoLoadingSteps,
  type DemoLoadingSteps,
  type DemoRepositories,
} from './demo-loading-steps';

/** Dépôts d'une préparation : ceux du chargement, et ceux que lit ou écrit une génération. */
export interface DemoPreparationRepositories extends DemoRepositories {
  ruleParameters: SiteRuleParametersRepository;
  absenceReferences: AbsenceWeekReferenceRepository;
  weekAbsences: WeekAbsencesSnapshotReader;
  generations: ScheduleGenerations;
}

/** Ce qu'une préparation appelle : le chargement, puis la demande du planning initial. */
export interface DemoPreparationSteps extends DemoLoadingSteps {
  generations: ScheduleGenerations;
  startScheduleGeneration: StartScheduleGeneration;
}

/** Assemble la génération comme l'application Nest, sur les dépôts de l'unité de travail. */
export function assembleDemoPreparationSteps(
  repositories: DemoPreparationRepositories,
  clock: Clock,
  ids: IdGenerator,
): DemoPreparationSteps {
  const { sites, positions, shiftTemplates, generations } = repositories;
  const getSite = new GetSite(sites);
  const getPosition = new GetPosition(sites, positions);
  const getDurations = new GetShiftTemplateDurations(sites, shiftTemplates);
  const getWeeklyCoverage = new GetWeeklyCoverage(
    new DemandSiteCatalogAdapter(getSite, new GetShiftTemplate(sites, shiftTemplates), getPosition),
    repositories.coverages,
  );
  const weekPlanning = new WeekPlanningAdapter(
    new OrganizationPlanningReader(getSite, getPosition, getDurations),
    staffPlanningReader(repositories, getDurations, getWeeklyCoverage, clock),
    getWeeklyCoverage,
    new GetSiteRuleParameters(new RulesSiteCatalogAdapter(getSite), repositories.ruleParameters),
  );
  return {
    ...assembleDemoLoadingSteps(repositories, clock, ids),
    generations,
    startScheduleGeneration: new StartScheduleGeneration(generations, weekPlanning, clock, ids),
  };
}

function staffPlanningReader(
  repositories: DemoPreparationRepositories,
  getDurations: GetShiftTemplateDurations,
  getWeeklyCoverage: GetWeeklyCoverage,
  clock: Clock,
): StaffPlanningReader {
  const { employees, contracts, absenceReferences } = repositories;
  const catalog = new OrganizationCatalogAdapter(
    new GetSite(repositories.sites),
    new GetSkill(repositories.skills),
  );
  const freezer = new AbsenceWeekReferenceFreezer(
    catalog,
    contracts,
    absenceReferences,
    new PlanningReferenceAdapter(
      new GetLatestWeekSchedule(repositories.generations),
      getDurations,
      getWeeklyCoverage,
    ),
  );
  const pending = new PendingWeekReferences(employees, freezer, absenceReferences, clock);
  return new StaffPlanningReader(
    new ListEmployees(catalog, employees),
    new ListContracts(employees, contracts),
    new PrepareWeekAbsences(catalog, repositories.weekAbsences, pending),
  );
}
