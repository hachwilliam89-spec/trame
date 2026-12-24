/** Toutes les données du contexte pour une organisation. */
export interface SchedulingDataEraser {
  eraseAll(organizationId: string): Promise<void>;
}

/** Les calculs, leurs événements et leurs messages d'une organisation disparaissent avec elle, définitivement. */
export class PurgeSchedulingData {
  constructor(private readonly eraser: SchedulingDataEraser) {}

  execute(organizationId: string): Promise<void> {
    return this.eraser.eraseAll(organizationId);
  }
}
