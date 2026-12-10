import { ShiftBreak, type ShiftTemplate } from '@trame/api/organization/domain';
import type { Clock } from '@trame/platform/clock';
import { ShiftTemplateNotFoundError } from '../not-found.errors';
import type { ShiftTemplateRepository } from '../ports/shift-template.repository';
import type { SiteRepository } from '../ports/site.repository';
import { findSiteOrThrow } from '../sites/find-site';
import { ShiftTemplateChangedError } from './shift-template-changed.error';

export interface RedefineShiftTemplateCommand {
  organizationId: string;
  siteId: string;
  shiftTemplateId: string;
  label: string;
  /** Heures locales du site. */
  start: Temporal.PlainTime;
  end: Temporal.PlainTime;
  break: { start: Temporal.PlainTime; durationMinutes: number };
  /** Révision lue avant la modification. */
  expectedRevision: number;
}

/**
 * Redéfinit tout un créneau type (US-094) : libellé, horaires et pause, pour tous les jours. Les
 * générations déjà calculées gardent leur instantané. L'écriture n'aboutit que si le créneau en
 * est toujours à la révision lue (`ShiftTemplateChangedError`).
 */
export class RedefineShiftTemplate {
  constructor(
    private readonly sites: SiteRepository,
    private readonly shiftTemplates: ShiftTemplateRepository,
    private readonly clock: Clock,
  ) {}

  async execute(command: RedefineShiftTemplateCommand): Promise<ShiftTemplate> {
    const current = await this.findOrThrow(command);
    if (current.revision !== command.expectedRevision) {
      throw new ShiftTemplateChangedError();
    }
    const redefined = current.redefine(
      {
        label: command.label,
        start: command.start,
        end: command.end,
        break: ShiftBreak.of(command.break.start, command.break.durationMinutes),
      },
      this.clock.now(),
    );
    const replaced = await this.shiftTemplates.replace(redefined);
    if (!replaced) {
      // Une autre écriture est passée entre la lecture et celle-ci : la relecture dit laquelle.
      await this.findOrThrow(command);
      throw new ShiftTemplateChangedError();
    }
    return redefined;
  }

  private async findOrThrow(command: RedefineShiftTemplateCommand): Promise<ShiftTemplate> {
    await findSiteOrThrow(this.sites, command.organizationId, command.siteId);
    const shiftTemplate = await this.shiftTemplates.findById(
      command.organizationId,
      command.siteId,
      command.shiftTemplateId,
    );
    if (shiftTemplate === undefined) {
      throw new ShiftTemplateNotFoundError();
    }
    return shiftTemplate;
  }
}
