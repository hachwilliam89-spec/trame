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
import {
  ScenarioState,
  type PlanningCatalog,
  type SavedValues,
  type ScenarioModification,
} from '@trame/web/scheduling/data-access';
import type { ScenarioRun } from './scenario-run';
import {
  lockedRuleLabels,
  modificationLines,
  needDays,
  needGroups,
  refusalNotice,
  ruleRows,
  type ModificationLine,
} from './scenario-view';
import { ValueStepper, type ValueChange } from './value-stepper';

/** Sous cette largeur, le panneau remplace la page (`scenario-panel.css`) : la liste y est repliée. */
const FULL_SCREEN_PANEL = '(max-width: 1100px)';

type ScenarioTab = 'needs' | 'rules';

/**
 * Panneau « Modifier le scénario » (US-094, maquette validée le 24 décembre 2026). Il enregistre
 * des données et ne juge aucune règle de planning : l'effet d'une modification vient du moteur.
 */
@Component({
  selector: 'tr-scenario-panel',
  imports: [ValueStepper],
  templateUrl: './scenario-panel.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(keydown.escape)': 'closed.emit()' },
})
export class ScenarioPanel {
  readonly catalog = input.required<PlanningCatalog>();
  readonly weekStartsOn = input.required<string>();
  readonly modifications = input.required<ScenarioModification[]>();
  /** `2 modifications depuis le calcul de 14 h 02`. */
  readonly countLabel = input.required<string>();
  readonly run = input.required<ScenarioRun>();
  /** Vrai pendant un calcul : le résultat doit correspondre à la liste affichée. */
  readonly locked = input.required<boolean>();
  readonly closed = output<void>();
  readonly runRequested = output<void>();
  readonly reloadRequested = output<void>();

  protected readonly scenario = inject(ScenarioState);
  private readonly title = viewChild.required<ElementRef<HTMLElement>>('title');
  private readonly count = viewChild.required<ElementRef<HTMLElement>>('count');

  protected readonly tab = signal<ScenarioTab>('needs');
  protected readonly listOpen = signal(!isFullScreenPanel());
  protected readonly chosenDay = linkedSignal(() => this.weekStartsOn());

  protected readonly days = computed(() => needDays(this.weekStartsOn(), this.modifications()));
  protected readonly needGroups = computed(() => {
    const needs = this.scenario.needs();
    if (needs === undefined) return [];
    return needGroups(this.chosenDay(), this.catalog(), needs.values(), this.modifications());
  });
  protected readonly ruleRows = computed(() => {
    const rules = this.scenario.rules();
    return rules === undefined
      ? []
      : ruleRows(rules.source(), rules.values(), this.modifications());
  });
  protected readonly lockedRules = computed(() => {
    const rules = this.scenario.rules();
    return rules === undefined ? [] : lockedRuleLabels(rules.source());
  });
  protected readonly lines = computed(() =>
    modificationLines(this.modifications(), this.catalog()),
  );
  protected readonly needsRefusal = computed(() => {
    const refusal = this.scenario.needs()?.refusal();
    return refusal && refusalNotice('need', refusal, this.catalog());
  });
  protected readonly rulesRefusal = computed(() => {
    const refusal = this.scenario.rules()?.refusal();
    return refusal && refusalNotice('rule', refusal, this.catalog());
  });

  constructor() {
    afterNextRender(() => this.title().nativeElement.focus());
  }

  protected save(kind: ScenarioModification['kind'], change: ValueChange): void {
    if (this.locked()) return;
    void this.tableOf(kind)?.change(change.key, change.value);
  }

  protected retry(kind: ScenarioModification['kind']): void {
    if (this.locked()) return;
    void this.tableOf(kind)?.retry();
  }

  /** La ligne va disparaître : le focus passe au décompte, qui annonce le nouveau total. */
  protected restore(line: ModificationLine): void {
    this.save(line.kind, { key: line.key, value: line.before });
    this.count().nativeElement.focus();
  }

  private tableOf(
    kind: ScenarioModification['kind'],
  ): Pick<SavedValues<never>, 'change' | 'retry'> | undefined {
    return kind === 'need' ? this.scenario.needs() : this.scenario.rules();
  }
}

function isFullScreenPanel(): boolean {
  return typeof matchMedia === 'function' && matchMedia(FULL_SCREEN_PANEL).matches;
}
