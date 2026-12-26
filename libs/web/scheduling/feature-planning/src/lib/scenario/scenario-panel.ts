import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  linkedSignal,
  output,
  signal,
  viewChild,
} from '@angular/core';
import type { ScheduleGenerationV1 } from '@trame/shared/contracts/scheduling';
import {
  ScenarioState,
  type AnyModification,
  type PlanningCatalog,
  type ScenarioModification,
} from '@trame/web/scheduling/data-access';
import { absenceRefusalNotice } from './absence-view';
import { AbsenceTab } from './absence-tab';
import { modificationLines, type ModificationLine } from './modification-lines';
import type { ScenarioRun } from './scenario-run';
import {
  lockedRuleLabels,
  needDays,
  needGroups,
  refusalNotice,
  ruleRows,
  type RefusalNotice,
} from './scenario-view';
import { SlotTab } from './slot-tab';
import { slotRefusalNotice } from './slot-view';
import { ValueStepper, type ValueChange } from './value-stepper';

/** Sous cette largeur, le panneau remplace la page (`scenario-panel.css`) : la liste y est repliée. */
const FULL_SCREEN_PANEL = '(max-width: 1100px)';

/** Une table du scénario : un onglet, et ce qu'elle n'a pas pu enregistrer. */
type ScenarioTable = 'absences' | 'needs' | 'slots' | 'rules';

const TABS: { table: ScenarioTable; label: string }[] = [
  { table: 'absences', label: 'Absences' },
  { table: 'needs', label: 'Besoins' },
  { table: 'slots', label: 'Créneaux' },
  { table: 'rules', label: 'Règles' },
];

/**
 * Panneau « Modifier le scénario » (US-094, maquette validée le 24 décembre 2026). Il enregistre
 * des données et ne juge aucune règle de planning : l'effet d'une modification vient du moteur.
 */
@Component({
  selector: 'tr-scenario-panel',
  imports: [AbsenceTab, SlotTab, ValueStepper],
  templateUrl: './scenario-panel.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  // Échap ne ferme que le panneau, même quand un guide l'écoute aussi.
  host: { '(keydown.escape)': '$event.stopPropagation(); closed.emit()' },
})
export class ScenarioPanel {
  readonly catalog = input.required<PlanningCatalog>();
  readonly weekStartsOn = input.required<string>();
  /** Le planning affiché ; `null` avant le premier calcul. */
  readonly schedule = input.required<ScheduleGenerationV1 | null>();
  readonly modifications = input.required<AnyModification[]>();
  /** `2 modifications depuis le calcul de 14 h 02`. */
  readonly countLabel = input.required<string>();
  readonly run = input.required<ScenarioRun>();
  /** Vrai pendant un calcul : le résultat doit correspondre à la liste affichée. */
  readonly locked = input.required<boolean>();
  readonly closed = output<void>();
  readonly runRequested = output<void>();
  readonly runCancelled = output<void>();
  readonly reloadRequested = output<void>();

  protected readonly scenario = inject(ScenarioState);
  private readonly title = viewChild.required<ElementRef<HTMLElement>>('title');
  private readonly count = viewChild.required<ElementRef<HTMLElement>>('count');

  protected readonly tabs = TABS;
  protected readonly tab = signal<ScenarioTable>('absences');
  protected readonly listOpen = signal(!isFullScreenPanel());
  protected readonly chosenDay = linkedSignal(() => this.weekStartsOn());

  private readonly valueModifications = computed(() =>
    this.modifications().filter(isValueModification),
  );
  protected readonly days = computed(() =>
    needDays(this.weekStartsOn(), this.valueModifications()),
  );
  protected readonly needGroups = computed(() => {
    const needs = this.scenario.needs();
    if (needs === undefined) return [];
    return needGroups(this.chosenDay(), this.catalog(), needs.values(), this.valueModifications());
  });
  protected readonly ruleRows = computed(() => {
    const rules = this.scenario.rules();
    return rules === undefined
      ? []
      : ruleRows(rules.source(), rules.values(), this.valueModifications());
  });
  protected readonly lockedRules = computed(() => {
    const rules = this.scenario.rules();
    return rules === undefined ? [] : lockedRuleLabels(rules.source());
  });
  protected readonly lines = computed(() =>
    modificationLines(this.modifications(), this.catalog(), this.weekStartsOn(), (key) =>
      this.scenario.knowsReason(key),
    ),
  );
  /** Tous onglets confondus : un échec reste visible après un changement d'onglet. */
  protected readonly refusals = computed(() => {
    const { absences, needs, slots, rules } = this.scenario;
    const catalog = this.catalog();
    const absence = absences()?.refusal();
    const need = needs()?.refusal();
    const slot = slots()?.refusal();
    const rule = rules()?.refusal();
    const notices: { table: ScenarioTable; notice: RefusalNotice | undefined }[] = [
      {
        table: 'absences',
        notice: absence && absenceRefusalNotice(absence, catalog, this.weekStartsOn()),
      },
      { table: 'needs', notice: need && refusalNotice('need', need, catalog) },
      { table: 'slots', notice: slot && slotRefusalNotice(slot, catalog.shiftTemplates) },
      { table: 'rules', notice: rule && refusalNotice('rule', rule, catalog) },
    ];
    return notices.flatMap(({ table, notice }) => (notice ? [{ table, ...notice }] : []));
  });

  constructor() {
    afterNextRender(() => this.title().nativeElement.focus());
  }

  protected save(table: 'needs' | 'rules', change: ValueChange): void {
    if (this.locked()) return;
    void this.scenario[table]()?.change(change.key, change.value);
  }

  protected retry(table: ScenarioTable): void {
    if (this.locked()) return;
    void this.scenario[table]()?.retry();
  }

  /** La ligne va disparaître : le focus passe au décompte, qui annonce le nouveau total. */
  protected restore(line: ModificationLine): void {
    if (this.locked()) return;
    void this.scenario.restore(line.modification);
    this.focusCount();
  }

  protected focusCount(): void {
    this.count().nativeElement.focus();
  }
}

function isValueModification(modification: AnyModification): modification is ScenarioModification {
  return modification.kind === 'need' || modification.kind === 'rule';
}

function isFullScreenPanel(): boolean {
  return typeof matchMedia === 'function' && matchMedia(FULL_SCREEN_PANEL).matches;
}
