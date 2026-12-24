/** Toutes les données du contexte pour une organisation. */
export interface OrganizationDataEraser {
  eraseAll(organizationId: string): Promise<void>;
}

/** Les sites, postes, créneaux et compétences d'une organisation disparaissent avec elle, définitivement. */
export class PurgeOrganizationData {
  constructor(private readonly eraser: OrganizationDataEraser) {}

  execute(organizationId: string): Promise<void> {
    return this.eraser.eraseAll(organizationId);
  }
}
