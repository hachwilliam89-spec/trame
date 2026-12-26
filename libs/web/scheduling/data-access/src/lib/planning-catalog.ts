import type {
  PositionV1,
  ShiftTemplateV1,
  SiteV1,
  SkillV1,
} from '@trame/shared/contracts/organization';
import type { EmployeeV1 } from '@trame/shared/contracts/staff';
import type { PlanningGateway } from './gateways';

/** Libellés du site : la génération ne porte que des identifiants (aucun nom n'est copié). */
export interface PlanningCatalog {
  site: SiteV1;
  positions: PositionV1[];
  /** Les libellés des habilitations ; leurs échéances viennent de l'instantané du calcul. */
  skills: SkillV1[];
  shiftTemplates: ShiftTemplateV1[];
  employees: EmployeeV1[];
}

/** Les libellés du site, lus ensemble : l'écran Planning et la comparaison les partagent. */
export async function readPlanningCatalog(
  api: PlanningGateway,
  siteId: string,
  signal: AbortSignal,
): Promise<PlanningCatalog> {
  const [site, positions, skills, shiftTemplates, employees] = await Promise.all([
    api.site(siteId, signal),
    api.positions(siteId, signal),
    api.skills(signal),
    api.shiftTemplates(siteId, signal),
    api.employees(siteId, signal),
  ]);
  return { site, positions, skills, shiftTemplates, employees };
}
