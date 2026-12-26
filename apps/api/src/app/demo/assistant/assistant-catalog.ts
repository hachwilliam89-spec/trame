import { ListPositions, ListShiftTemplates, ListSkills } from '@trame/api/organization/application';
import { ListEmployees } from '@trame/api/staff/application';
import { readAllPages } from '../../context-ports/read-all-pages';
import type { DemoSession } from '../access/demo-sessions';
import { employeeReference } from './employee-reference';

/** Ce qui remplace chaque identifiant interne dans une réponse, dans l'ordre des listes. */
export interface AssistantCatalog {
  readonly positionNames: ReadonlyMap<string, string>;
  readonly shiftTemplateLabels: ReadonlyMap<string, string>;
  readonly skillNames: ReadonlyMap<string, string>;
  readonly employeeReferences: ReadonlyMap<string, string>;
}

export class ReadAssistantCatalog {
  constructor(
    private readonly listPositions: ListPositions,
    private readonly listShiftTemplates: ListShiftTemplates,
    private readonly listSkills: ListSkills,
    private readonly listEmployees: ListEmployees,
  ) {}

  async execute({ organizationId, siteId }: DemoSession): Promise<AssistantCatalog> {
    const positions = await readAllPages((page) =>
      this.listPositions.execute({ organizationId, siteId, page }),
    );
    const shiftTemplates = await readAllPages((page) =>
      this.listShiftTemplates.execute({ organizationId, siteId, page }),
    );
    const skills = await readAllPages((page) => this.listSkills.execute({ organizationId, page }));
    const employees = await readAllPages((page) =>
      this.listEmployees.execute({ organizationId, siteId, page }),
    );
    return {
      positionNames: new Map(positions.map(({ id, name }) => [id, name])),
      shiftTemplateLabels: new Map(shiftTemplates.map(({ id, label }) => [id, label])),
      skillNames: new Map(skills.map(({ id, name }) => [id, name])),
      employeeReferences: new Map(employees.map(({ id }, index) => [id, employeeReference(index)])),
    };
  }
}

/** Le nom ou le repère d'un identifiant. Il manque seulement si les données sont incohérentes. */
export function designationOf(id: string, designations: ReadonlyMap<string, string>): string {
  const designation = designations.get(id);
  if (designation === undefined) {
    throw new Error('Identifiant absent du catalogue de la démonstration.');
  }
  return designation;
}
