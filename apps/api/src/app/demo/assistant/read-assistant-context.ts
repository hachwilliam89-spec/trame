import {
  GetSite,
  ListPositions,
  ListShiftTemplates,
  ListSkills,
} from '@trame/api/organization/application';
import type { ShiftTemplate } from '@trame/api/organization/domain';
import type { AssistantContextV1 } from '@trame/shared/contracts';
import { readAllPages } from '../../context-ports/read-all-pages';
import type { DemoSession } from '../access/demo-sessions';
import type { ReadAssistantEmployees } from './read-assistant-employees';
import { type SkillNames, skillNameOf } from './skill-names';

const DAYS_FROM_MONDAY_TO_SUNDAY = 6;

/**
 * Réunit, par les use cases publics des contextes, ce qu'un assistant peut savoir de la
 * démonstration. Construit champ par champ : rien de nouveau ne part vers un modèle de langage
 * sans être écrit ici.
 */
export class ReadAssistantContext {
  constructor(
    private readonly getSite: GetSite,
    private readonly listPositions: ListPositions,
    private readonly listShiftTemplates: ListShiftTemplates,
    private readonly listSkills: ListSkills,
    private readonly readEmployees: ReadAssistantEmployees,
  ) {}

  async execute(session: DemoSession): Promise<AssistantContextV1> {
    const { organizationId, siteId, weekStartsOn } = session;
    const site = await this.getSite.execute({ organizationId, siteId });
    const skillNames = await this.skillNamesOf(organizationId);
    const positions = await readAllPages((page) =>
      this.listPositions.execute({ organizationId, siteId, page }),
    );
    const shiftTemplates = await readAllPages((page) =>
      this.listShiftTemplates.execute({ organizationId, siteId, page }),
    );
    return {
      site: { name: site.name, timeZone: site.timeZone.id },
      week: {
        startsOn: weekStartsOn.toString(),
        endsOn: weekStartsOn.add({ days: DAYS_FROM_MONDAY_TO_SUNDAY }).toString(),
      },
      demoExpiresAt: session.expiresAt.toString(),
      positions: positions.map(({ name, skillIds }) => ({
        name,
        requiredSkills: skillIds.map((skillId) => skillNameOf(skillId, skillNames)),
      })),
      shiftTemplates: shiftTemplates.map(toAssistantShiftTemplate),
      employees: await this.readEmployees.execute(session, skillNames),
    };
  }

  private async skillNamesOf(organizationId: string): Promise<SkillNames> {
    const skills = await readAllPages((page) => this.listSkills.execute({ organizationId, page }));
    return new Map(skills.map(({ id, name }) => [id, name]));
  }
}

function toAssistantShiftTemplate(
  shiftTemplate: ShiftTemplate,
): AssistantContextV1['shiftTemplates'][number] {
  return {
    label: shiftTemplate.label,
    startTime: toMinutePrecision(shiftTemplate.start),
    endTime: toMinutePrecision(shiftTemplate.end),
    break: {
      startTime: toMinutePrecision(shiftTemplate.break.start),
      durationMinutes: shiftTemplate.break.durationMinutes,
    },
  };
}

function toMinutePrecision(time: Temporal.PlainTime): string {
  return time.toString({ smallestUnit: 'minute' });
}
