/** Toutes les données du contexte pour une organisation. */
export interface StaffDataEraser {
  eraseAll(organizationId: string): Promise<void>;
}

/** Les salariés, contrats, habilitations et absences d'une organisation disparaissent avec elle, définitivement. */
export class PurgeStaffData {
  constructor(private readonly eraser: StaffDataEraser) {}

  execute(organizationId: string): Promise<void> {
    return this.eraser.eraseAll(organizationId);
  }
}
