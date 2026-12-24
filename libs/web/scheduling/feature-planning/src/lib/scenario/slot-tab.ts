import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import {
  ScenarioState,
  slotHours,
  type AnyModification,
  type SlotHours,
} from '@trame/web/scheduling/data-access';
import { SlotEditor } from './slot-editor';
import { byStartTime } from './scenario-view';

/** Onglet Créneaux : les horaires de chaque créneau type du site (US-094). */
@Component({
  selector: 'tr-slot-tab',
  imports: [SlotEditor],
  template: `
    <p class="meta">Un horaire vaut pour toute l’équipe et pour tous les jours de la semaine.</p>
    @for (slot of slots(); track slot.id) {
      <tr-slot-editor
        [label]="slot.label"
        [hours]="slot.hours"
        [before]="slot.before"
        [locked]="locked()"
        [saving]="saving()"
        (submitted)="save(slot.id, $event)"
      />
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SlotTab {
  readonly modifications = input.required<AnyModification[]>();
  readonly locked = input.required<boolean>();

  private readonly scenario = inject(ScenarioState);
  protected readonly saving = computed(() => this.scenario.slots()?.saving() === true);
  protected readonly slots = computed(() => {
    const before = new Map<string, SlotHours>();
    for (const modification of this.modifications()) {
      if (modification.kind === 'slot') before.set(modification.key, modification.before);
    }
    return byStartTime(this.scenario.slots()?.items() ?? []).map((template) => ({
      id: template.id,
      label: template.label,
      hours: slotHours(template),
      before: before.get(template.id),
    }));
  });

  protected save(shiftTemplateId: string, hours: SlotHours): void {
    if (this.locked()) return;
    void this.scenario.slots()?.submit({ shiftTemplateId, hours });
  }
}
