/** Toutes les données du contexte pour une organisation. */
export interface DemandDataEraser {
  eraseAll(organizationId: string): Promise<void>;
}

/** Les besoins de couverture d'une organisation disparaissent avec elle, définitivement. */
export class PurgeDemandData {
  constructor(private readonly eraser: DemandDataEraser) {}

  execute(organizationId: string): Promise<void> {
    return this.eraser.eraseAll(organizationId);
  }
}
