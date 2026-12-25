import { GetWeeklyCoverage, type WeeklyCoverageRepository } from '@trame/api/demand/application';
import {
  GetPosition,
  GetShiftTemplate,
  GetShiftTemplateDurations,
  GetSite,
  GetSkill,
  type PositionRepository,
  type ShiftTemplateRepository,
  type SiteRepository,
  type SkillRepository,
} from '@trame/api/organization/application';
import { GetLatestWeekSchedule, type ScheduleGenerations } from '@trame/api/scheduling/application';
import {
  AbsenceWeekReferenceFreezer,
  type AbsenceWeekReferenceRepository,
  type ContractRepository,
} from '@trame/api/staff/application';
import { SiteCatalogAdapter } from '../demand/site-catalog.adapter';
import { OrganizationCatalogAdapter } from '../staff/organization-catalog.adapter';
import { PlanningReferenceAdapter } from '../staff/planning-reference.adapter';

/** Dépôts que lit ou écrit la valorisation d'une absence (US-033). */
export interface DemoAbsenceRepositories {
  sites: SiteRepository;
  skills: SkillRepository;
  positions: PositionRepository;
  shiftTemplates: ShiftTemplateRepository;
  contracts: ContractRepository;
  coverages: WeeklyCoverageRepository;
  absenceReferences: AbsenceWeekReferenceRepository;
  generations: ScheduleGenerations;
}

/** Assemblé comme dans l'application Nest, pour le chargement comme pour la génération. */
export function assembleAbsenceFreezer(
  repositories: DemoAbsenceRepositories,
): AbsenceWeekReferenceFreezer {
  const { sites, positions, shiftTemplates } = repositories;
  const getSite = new GetSite(sites);
  const siteCatalog = new SiteCatalogAdapter(
    getSite,
    new GetShiftTemplate(sites, shiftTemplates),
    new GetPosition(sites, positions),
  );
  return new AbsenceWeekReferenceFreezer(
    new OrganizationCatalogAdapter(getSite, new GetSkill(repositories.skills)),
    repositories.contracts,
    repositories.absenceReferences,
    new PlanningReferenceAdapter(
      new GetLatestWeekSchedule(repositories.generations),
      new GetShiftTemplateDurations(sites, shiftTemplates),
      new GetWeeklyCoverage(siteCatalog, repositories.coverages),
    ),
  );
}
