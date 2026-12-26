import { DefineWeeklyCoverage, type SiteCatalog } from '@trame/api/demand/application';
import {
  CreatePosition,
  CreateShiftTemplate,
  CreateSite,
  CreateSkill,
  GetPosition,
  GetShiftTemplate,
  GetSite,
  GetSkill,
  ListSites,
} from '@trame/api/organization/application';
import {
  type AbsenceRepository,
  CreateContract,
  CreateEmployee,
  DeclareAbsence,
  type EmployeeRepository,
  type OrganizationCatalog,
} from '@trame/api/staff/application';
import type { Clock } from '@trame/platform/clock';
import type { IdGenerator } from '@trame/platform/ids';
import { SiteCatalogAdapter } from '../demand/site-catalog.adapter';
import { OrganizationCatalogAdapter } from '../staff/organization-catalog.adapter';
import { type DemoAbsenceRepositories, assembleAbsenceFreezer } from './demo-absence-freezer';

/** Dépôts des trois contextes qu'un chargement remplit. */
export interface DemoRepositories extends DemoAbsenceRepositories {
  employees: EmployeeRepository;
  absences: AbsenceRepository;
}

/** Use cases publics d'`organization`, `staff` et `demand` qu'un chargement appelle. */
export interface DemoLoadingSteps {
  listSites: ListSites;
  createSite: CreateSite;
  createSkill: CreateSkill;
  createPosition: CreatePosition;
  createShiftTemplate: CreateShiftTemplate;
  createEmployee: CreateEmployee;
  createContract: CreateContract;
  defineWeeklyCoverage: DefineWeeklyCoverage;
  declareAbsence: DeclareAbsence;
}

/**
 * Assemble les use cases comme l'application Nest, adaptateurs entre contextes compris : chaque
 * use case relit ce que les précédents ont écrit par les mêmes dépôts.
 */
export function assembleDemoLoadingSteps(
  repositories: DemoRepositories,
  clock: Clock,
  ids: IdGenerator,
): DemoLoadingSteps {
  const { sites, skills, positions, shiftTemplates, employees, contracts, coverages } =
    repositories;
  const getSite = new GetSite(sites);
  const organizationCatalog: OrganizationCatalog = new OrganizationCatalogAdapter(
    getSite,
    new GetSkill(skills),
  );
  const siteCatalog: SiteCatalog = new SiteCatalogAdapter(
    getSite,
    new GetShiftTemplate(sites, shiftTemplates),
    new GetPosition(sites, positions),
  );

  return {
    listSites: new ListSites(sites),
    createSite: new CreateSite(sites, clock, ids),
    createSkill: new CreateSkill(skills, clock, ids),
    createPosition: new CreatePosition(sites, skills, positions, clock, ids),
    createShiftTemplate: new CreateShiftTemplate(sites, shiftTemplates, clock, ids),
    createEmployee: new CreateEmployee(organizationCatalog, employees, clock, ids),
    createContract: new CreateContract(employees, contracts, clock, ids),
    defineWeeklyCoverage: new DefineWeeklyCoverage(siteCatalog, coverages, clock),
    declareAbsence: new DeclareAbsence(
      employees,
      repositories.absences,
      assembleAbsenceFreezer(repositories),
      clock,
      ids,
    ),
  };
}
