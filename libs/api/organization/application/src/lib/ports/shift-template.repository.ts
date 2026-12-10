import type { ShiftTemplate } from '@trame/api/organization/domain';
import type { Page, PageRequest } from '@trame/platform/pagination';

/** Créneaux types enregistrés. Chaque lecture est limitée à une organisation et à un site. */
export interface ShiftTemplateRepository {
  add(shiftTemplate: ShiftTemplate): Promise<void>;

  /**
   * Remplace le créneau, seulement s'il en est toujours à la révision précédente
   * (`shiftTemplate.revision - 1`). Vérification et écriture sont atomiques. `false` si le
   * créneau a changé ou disparu entre-temps : rien n'est modifié (US-094).
   */
  replace(shiftTemplate: ShiftTemplate): Promise<boolean>;

  /** `undefined` si le créneau n'existe pas pour ce site dans cette organisation. */
  findById(
    organizationId: string,
    siteId: string,
    shiftTemplateId: string,
  ): Promise<ShiftTemplate | undefined>;

  /** Créneaux types du site, par ordre de création. */
  listBySite(
    organizationId: string,
    siteId: string,
    page: PageRequest,
  ): Promise<Page<ShiftTemplate>>;
}
