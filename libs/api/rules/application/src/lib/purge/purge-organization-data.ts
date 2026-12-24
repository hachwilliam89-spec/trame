/** Toutes les données du contexte pour une organisation. */
export interface RulesDataEraser {
  eraseAll(organizationId: string): Promise<void>;
}

/** Les paramètres des règles d'une organisation disparaissent avec elle, définitivement. */
export class PurgeRulesData {
  constructor(private readonly eraser: RulesDataEraser) {}

  execute(organizationId: string): Promise<void> {
    return this.eraser.eraseAll(organizationId);
  }
}
