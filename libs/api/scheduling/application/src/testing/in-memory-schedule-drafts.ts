import type { ScheduleDraft } from '@trame/api/scheduling/domain';
import { ScheduleDraftChangedError } from '../lib/draft/draft.errors';
import type { ScheduleDrafts } from '../lib/draft/schedule-drafts';

export class InMemoryScheduleDrafts implements ScheduleDrafts {
  private readonly drafts = new Map<string, ScheduleDraft>();

  async find(organizationId: string, generationId: string): Promise<ScheduleDraft | undefined> {
    const draft = this.drafts.get(generationId);
    return draft?.organizationId === organizationId ? draft : undefined;
  }

  async save(draft: ScheduleDraft): Promise<void> {
    const currentVersion = this.drafts.get(draft.generationId)?.version ?? 0;
    if (draft.version !== currentVersion + 1) {
      throw new ScheduleDraftChangedError(currentVersion);
    }
    this.drafts.set(draft.generationId, draft);
  }
}
