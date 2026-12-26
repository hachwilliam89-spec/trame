import { ListContracts, ListEmployees } from '@trame/api/staff/application';
import type { Employee } from '@trame/api/staff/domain';
import type { AssistantContextV1 } from '@trame/shared/contracts';
import { readAllPages } from '../../context-ports/read-all-pages';
import type { DemoSession } from '../access/demo-sessions';
import { employeeReference } from './employee-reference';
import { type SkillNames, skillNameOf } from './skill-names';

type AssistantEmployee = AssistantContextV1['employees'][number];

/** Les salariés de la démonstration, sans leur nom : c'est ici que le repère le remplace. */
export class ReadAssistantEmployees {
  constructor(
    private readonly listEmployees: ListEmployees,
    private readonly listContracts: ListContracts,
  ) {}

  async execute(session: DemoSession, skillNames: SkillNames): Promise<AssistantEmployee[]> {
    const { organizationId, siteId } = session;
    const employees = await readAllPages((page) =>
      this.listEmployees.execute({ organizationId, siteId, page }),
    );
    const assistantEmployees: AssistantEmployee[] = [];
    for (const [index, employee] of employees.entries()) {
      assistantEmployees.push({
        reference: employeeReference(index),
        qualifications: employee.qualifications.map(({ skillId, expiresOn }) => ({
          skill: skillNameOf(skillId, skillNames),
          expiresOn: expiresOn?.toString() ?? null,
        })),
        contract: await this.contractOf(employee, session.weekStartsOn),
      });
    }
    return assistantEmployees;
  }

  private async contractOf(
    { id: employeeId, organizationId }: Employee,
    weekStartsOn: Temporal.PlainDate,
  ): Promise<AssistantEmployee['contract']> {
    const contracts = await readAllPages((page) =>
      this.listContracts.execute({ organizationId, employeeId, page }),
    );
    const current = contracts.find((contract) => contract.coversWeek(weekStartsOn));
    if (current === undefined) {
      return null;
    }
    const { weeklyMinutesMin, weeklyMinutesMax } = current;
    return { weeklyMinutesMin, weeklyMinutesMax };
  }
}
