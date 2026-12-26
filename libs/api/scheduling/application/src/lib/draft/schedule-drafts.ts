import type { ScheduleDraft } from '@trame/api/scheduling/domain';

export interface ScheduleDrafts {
  /** `undefined` : personne n'a encore ajusté ce planning. */
  find(organizationId: string, generationId: string): Promise<ScheduleDraft | undefined>;
  /**
   * Enregistre `draft` seulement si la version enregistrée est encore la précédente ; sinon, lève
   * `ScheduleDraftChangedError` sans rien écraser.
   */
  save(draft: ScheduleDraft): Promise<void>;
}
