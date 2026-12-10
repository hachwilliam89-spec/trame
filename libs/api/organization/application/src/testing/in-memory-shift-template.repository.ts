import type { ShiftTemplate } from '@trame/api/organization/domain';
import { type Page, type PageRequest, pageOf } from '@trame/platform/pagination';
import type { ShiftTemplateRepository } from '../lib/ports/shift-template.repository';

/** Dépôt en mémoire, pour les tests. */
export class InMemoryShiftTemplateRepository implements ShiftTemplateRepository {
  private shiftTemplates: ShiftTemplate[] = [];

  async add(shiftTemplate: ShiftTemplate): Promise<void> {
    this.shiftTemplates.push(shiftTemplate);
  }

  async replace(shiftTemplate: ShiftTemplate): Promise<boolean> {
    const index = this.shiftTemplates.findIndex(
      (stored) =>
        stored.id === shiftTemplate.id &&
        stored.organizationId === shiftTemplate.organizationId &&
        stored.siteId === shiftTemplate.siteId &&
        stored.revision === shiftTemplate.revision - 1,
    );
    if (index === -1) {
      return false;
    }
    this.shiftTemplates[index] = shiftTemplate;
    return true;
  }

  /** Vide le dépôt : simule une suppression concurrente dans les tests. */
  protected removeAll(): void {
    this.shiftTemplates = [];
  }

  async findById(
    organizationId: string,
    siteId: string,
    shiftTemplateId: string,
  ): Promise<ShiftTemplate | undefined> {
    return this.ofSite(organizationId, siteId).find(
      (shiftTemplate) => shiftTemplate.id === shiftTemplateId,
    );
  }

  async listBySite(
    organizationId: string,
    siteId: string,
    page: PageRequest,
  ): Promise<Page<ShiftTemplate>> {
    return pageOf(this.ofSite(organizationId, siteId), page);
  }

  private ofSite(organizationId: string, siteId: string): ShiftTemplate[] {
    return this.shiftTemplates.filter(
      (shiftTemplate) =>
        shiftTemplate.organizationId === organizationId && shiftTemplate.siteId === siteId,
    );
  }
}
