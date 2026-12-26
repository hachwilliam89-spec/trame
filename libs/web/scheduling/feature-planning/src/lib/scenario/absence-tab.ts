import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  linkedSignal,
  output,
  signal,
  untracked,
} from '@angular/core';
import type { ScheduleGenerationV1 } from '@trame/shared/contracts/scheduling';
import {
  ScenarioEditing,
  ScenarioState,
  type PlanningCatalog,
} from '@trame/web/scheduling/data-access';
import { weekDays } from '../calendar';
import {
  ABSENCE_REASONS,
  absenceFormError,
  absencePeriodOf,
  absenceRows,
  initialAbsenceForm,
  type AbsenceForm,
  type AbsenceRow,
} from './absence-view';

/** Onglet Absences : la liste de la semaine et la déclaration d'une absence (US-094). */
@Component({
  selector: 'tr-absence-tab',
  templateUrl: './absence-tab.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AbsenceTab {
  readonly catalog = input.required<PlanningCatalog>();
  readonly weekStartsOn = input.required<string>();
  /** Le planning affiché ; `null` avant le premier calcul. */
  readonly schedule = input.required<ScheduleGenerationV1 | null>();
  readonly locked = input.required<boolean>();
  /** Une ligne va disparaître : le panneau place le focus. */
  readonly deleted = output<void>();

  private readonly scenario = inject(ScenarioState);
  private readonly editing = inject(ScenarioEditing);
  protected readonly reasons = ABSENCE_REASONS;
  protected readonly days = computed(() => weekDays(this.weekStartsOn()));

  private readonly absences = computed(() => this.scenario.absences()?.items().absences ?? []);
  protected readonly rows = computed(() =>
    absenceRows(this.absences(), this.catalog(), this.weekStartsOn(), this.schedule()),
  );
  /** L'absence proposée par un guide, tant qu'elle n'est pas déclarée. */
  private readonly suggestion = computed(() => {
    const suggestion = this.editing.suggestedAbsence();
    const isDeclared = this.absences().some(
      ({ employeeId }) => employeeId === suggestion?.employeeId,
    );
    return isDeclared ? undefined : suggestion;
  });
  protected readonly saving = computed(() => this.scenario.absences()?.saving() === true);

  private readonly declaredCount = signal(0);
  /** Les valeurs de départ des champs ; une nouvelle clé les recrée, donc les réinitialise. */
  protected readonly initialForm = computed(() => ({
    key: `${this.weekStartsOn()}/${this.declaredCount()}`,
    // Lue une fois par fiche : une proposition changée ensuite n'efface pas la saisie en cours.
    values: initialAbsenceForm(this.catalog(), this.weekStartsOn(), untracked(this.suggestion)),
  }));
  protected readonly form = linkedSignal(() => this.initialForm().values);
  /** L'erreur attend une première tentative, puis disparaît dès la correction. */
  private readonly attempted = signal(false);
  private readonly formError = computed(() =>
    absenceFormError(this.form(), this.absences(), this.catalog().site.timeZone),
  );
  protected readonly shownError = computed(() => (this.attempted() ? this.formError() : undefined));

  protected edit(changes: Partial<AbsenceForm>): void {
    this.form.update((form) => ({ ...form, ...changes }));
  }

  protected chooseReason(id: string): void {
    const reason = this.reasons.find((candidate) => candidate.id === id);
    if (reason !== undefined) this.edit({ reason: reason.id });
  }

  protected async declare(): Promise<void> {
    if (this.locked() || this.saving()) return;
    this.attempted.set(true);
    if (this.formError() !== undefined) return;
    const form = this.form();
    this.attempted.set(false);
    const period = absencePeriodOf(form, this.catalog().site.timeZone);
    const isSaved = await this.scenario.declareAbsence(period, form.reason);
    if (isSaved) this.declaredCount.update((count) => count + 1);
  }

  protected delete(row: AbsenceRow): void {
    if (this.locked() || this.saving()) return;
    void this.scenario.deleteAbsence(row.absence);
    this.deleted.emit();
  }
}
