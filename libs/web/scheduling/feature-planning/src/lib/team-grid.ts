import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  input,
  linkedSignal,
  output,
  signal,
  viewChild,
} from '@angular/core';
import type { AdjustmentTarget } from './adjustment/adjustment-choices';
import type { DropVerdict, DropZone } from './adjustment/adjustment-drag';
import { DragSource, DropTarget } from './adjustment/drag-directives';
import { foundLabel, matchesEmployee } from './employee-search';
import type { DisplayedDay, PlanningView } from './planning-view';
import { followedMedia } from './followed-media';
import type { GridChanges } from './planning-versions';
import type { ProposedCells } from './proposal/proposal-view';
import type { TeamGroup } from './team-groups';
import type { TeamCell, TeamRow } from './team-view';
import { WeekCoverage } from './week-coverage';

/** Sous 560 px, la vue Jour remplace la semaine complète (maquette validée). */
const NARROW_SCREEN = '(max-width: 560px)';

/** Semaine : les sept jours ; Jour : un seul ; Par poste : la couverture de chaque besoin. */
export type GridMode = 'week' | 'day' | 'position';

interface SelectedCell {
  employeeId: string;
  date: string;
  shiftId: string;
}

/** La case choisie pour l'ajuster, et son bouton, qui reprendra le focus. */
export interface PickedCell {
  target: AdjustmentTarget;
  trigger: HTMLElement;
}

/**
 * Grille de l'équipe : vues Semaine, Jour et Par poste, recherche d'un salarié et fiche de la
 * semaine. La recherche ne filtre que les lignes : la couverture reste celle du site entier.
 */
@Component({
  selector: 'tr-team-grid',
  templateUrl: './team-grid.html',
  imports: [DragSource, DropTarget, WeekCoverage],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    // Échap referme la fiche d'un salarié, où que soit le focus dans la grille.
    '(keydown.escape)': 'closeEmployee()',
    '(document:keydown)': 'focusSearchOnSlash($event)',
  },
})
export class TeamGrid {
  readonly view = input.required<PlanningView>();
  readonly changes = input<GridChanges>();
  readonly before = input(false);
  /** Vrai si le bouton « Ajuster à la main » est proposé. */
  readonly canAdjust = input(false);
  /** Pendant l'ajustement, une case se choisit et les places à pourvoir s'affichent (US-072). */
  readonly adjusting = input(false);
  readonly target = input<AdjustmentTarget>();
  /** Pendant un glisser-déposer : le jour concerné et le verdict de chaque personne. */
  readonly dropZone = input<DropZone>();
  /** Les cases qu'un changement proposé par un assistant toucherait (#168). */
  readonly proposed = input<ProposedCells>();
  readonly adjustRequested = output<void>();
  readonly picked = output<PickedCell>();

  private readonly injector = inject(Injector);
  private readonly narrow = followedMedia(NARROW_SCREEN);
  private readonly selectedCell = linkedSignal<SelectedCell | undefined>(() => {
    this.view();
    return undefined;
  });
  /** Une proposition amène à son jour ; ensuite, le jour reste celui que la personne lit. */
  private readonly chosenDay = linkedSignal<string | undefined, string | undefined>({
    source: () => this.proposed()?.firstDate,
    computation: (proposedDay, previous) => proposedDay ?? previous?.value,
  });
  private readonly adjustButton = viewChild<ElementRef<HTMLButtonElement>>('adjustButton');
  private readonly closeButton = viewChild<ElementRef<HTMLButtonElement>>('closeButton');
  private readonly searchField = viewChild<ElementRef<HTMLInputElement>>('searchField');
  private employeeTrigger?: HTMLElement;

  protected readonly mode = signal<GridMode>('week');
  protected readonly query = signal('');
  protected readonly openEmployeeId = linkedSignal<string | undefined>(() => {
    this.view();
    return undefined;
  });
  protected readonly canShowWeek = computed(() => !this.narrow());
  /** Sur écran étroit, la semaine s'affiche jour par jour. */
  protected readonly shownMode = computed<GridMode>(() => {
    const needsCells = this.adjusting() && this.mode() === 'position';
    const mode = needsCells ? 'week' : this.mode();
    return mode === 'week' && this.narrow() ? 'day' : mode;
  });
  protected readonly dayChoices = computed(() =>
    this.view().days.filter((day) => day.hasNeeds || this.changes()?.days.has(day.date)),
  );
  protected readonly shownDay = computed<DisplayedDay | undefined>(() => {
    const choices = this.dayChoices();
    const chosen = choices.find((day) => day.date === this.chosenDay());
    return chosen ?? choices[0];
  });
  protected readonly visibleDays = computed<{ day: DisplayedDay; index: number }[]>(() => {
    const days = this.view().days.map((day, index) => ({ day, index }));
    if (this.shownMode() === 'week') return days;
    return days.filter((entry) => entry.day.date === this.shownDay()?.date);
  });
  protected readonly columnCount = computed(() => this.visibleDays().length + 2);
  protected readonly groups = computed<TeamGroup[]>(() => {
    const query = this.query();
    const groups: TeamGroup[] = [];
    for (const group of this.view().groups) {
      const rows = group.rows.filter((row) => matchesEmployee(row.name, query));
      if (rows.length > 0) groups.push({ ...group, rows });
    }
    return groups;
  });
  /** Annoncé aux lecteurs d'écran pendant une recherche ; vide sinon. */
  protected readonly searchStatus = computed(() => {
    if (this.query().trim() === '') return '';
    let found = 0;
    for (const group of this.groups()) found += group.rows.length;
    return foundLabel(found);
  });
  protected readonly cellDetail = computed(() => {
    const selected = this.selectedCell();
    if (selected === undefined) return undefined;
    const row = this.view().team.find((candidate) => candidate.employeeId === selected.employeeId);
    const day = row?.week.find((entry) => entry.date === selected.date);
    return day?.cells.find((cell) => cell.shiftId === selected.shiftId)?.detail;
  });

  /** Les places à pourvoir de chaque jour affiché. */
  protected readonly openPlaces = computed(() =>
    this.visibleDays().map(({ day }) => ({
      date: day.date,
      hasNeeds: day.hasNeeds,
      places: this.view().openPlaces.filter((place) => place.date === day.date),
    })),
  );

  focusAdjustButton(): void {
    this.adjustButton()?.nativeElement.focus();
  }

  protected chooseMode(mode: GridMode): void {
    this.mode.set(mode);
    this.selectedCell.set(undefined);
  }

  protected chooseDay(date: string): void {
    this.chosenDay.set(date);
    this.selectedCell.set(undefined);
  }

  protected search(query: string): void {
    this.query.set(query);
  }

  /** Échap vide la recherche sans refermer la fiche ouverte. */
  protected clearSearch(event: Event): void {
    if (this.query() === '') return;
    event.stopPropagation();
    this.query.set('');
  }

  /** `/` mène à la recherche, sauf pendant une saisie. */
  protected focusSearchOnSlash(event: KeyboardEvent): void {
    if (event.key !== '/' || isTyping(event.target)) return;
    event.preventDefault();
    this.searchField()?.nativeElement.focus();
  }

  protected pick(target: AdjustmentTarget, trigger: EventTarget | null): void {
    if (trigger instanceof HTMLElement) this.picked.emit({ target, trigger });
  }

  /** Un second appui sur le même créneau referme son détail. */
  protected inspect(row: TeamRow, date: string, cell: TeamCell, trigger: EventTarget | null): void {
    if (this.adjusting()) {
      this.pick({ shiftId: cell.shiftId, employeeId: row.employeeId }, trigger);
      return;
    }
    if (this.isInspected(row, cell)) {
      this.selectedCell.set(undefined);
      return;
    }
    this.selectedCell.set({ employeeId: row.employeeId, date, shiftId: cell.shiftId });
  }

  /** Le verdict du moteur, le jour de l'affectation qui glisse. */
  protected dropVerdict(row: TeamRow, date: string): DropVerdict | undefined {
    const zone = this.dropZone();
    return zone?.date === date ? zone.verdicts.get(row.employeeId) : undefined;
  }

  /** Ni affectation ni absence ce jour-là. */
  protected isUnplanned(row: TeamRow, dayIndex: number): boolean {
    const cells = row.cells[dayIndex] ?? [];
    const absences = row.absences[dayIndex] ?? [];
    return cells.length === 0 && absences.length === 0;
  }

  protected isInspected(row: TeamRow, cell: TeamCell): boolean {
    const selected = this.adjusting() ? this.target() : this.selectedCell();
    return selected?.employeeId === row.employeeId && selected.shiftId === cell.shiftId;
  }

  protected cellLabel(row: TeamRow, day: DisplayedDay, cell: TeamCell): string {
    const visible = cell.roleTag ? `${cell.compactHours} ${cell.roleTag}` : cell.compactHours;
    return `${visible}, ${row.name}, ${day.name} ${day.dayOfMonth}, ${cell.shiftLabel}, ${cell.positionName}`;
  }

  protected toggleEmployee(row: TeamRow, trigger: EventTarget | null): void {
    if (this.openEmployeeId() === row.employeeId) {
      this.closeEmployee();
      return;
    }
    this.employeeTrigger = trigger instanceof HTMLElement ? trigger : undefined;
    this.openEmployeeId.set(row.employeeId);
    afterNextRender(() => this.closeButton()?.nativeElement.focus(), { injector: this.injector });
  }

  protected closeEmployee(): void {
    if (this.openEmployeeId() === undefined) return;
    this.openEmployeeId.set(undefined);
    this.employeeTrigger?.focus();
    this.employeeTrigger = undefined;
  }
}

function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  return ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
}
