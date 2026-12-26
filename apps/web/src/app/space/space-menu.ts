import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';

/**
 * Dit à une personne qui a un compte dans quel espace elle se trouve, et la mène à l'autre.
 * Une liste de boutons qui se déplie : Tab la parcourt, Échap la ferme et rend le focus.
 */
@Component({
  selector: 'tr-space-menu',
  templateUrl: './space-menu.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(keydown.escape)': 'closeAndFocus()',
    '(document:pointerdown)': 'closeFromOutside($event)',
    '(focusout)': 'closeFromOutside($event)',
  },
})
export class SpaceMenu {
  readonly current = input.required<'compte' | 'demo'>();
  /** Vide dans la démonstration : elle ne lit pas le compte. */
  readonly roleLabel = input<string>();
  readonly isDemoOpen = input(false);
  /** Dernier jour de la démonstration en cours ; vide s'il n'y en a pas. */
  readonly demoEndDay = input<string>();
  readonly isOpeningDemo = input(false);
  readonly opened = output();
  readonly accountRequested = output();
  readonly demoRequested = output();
  readonly logoutRequested = output();

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly trigger = viewChild.required<ElementRef<HTMLButtonElement>>('trigger');
  protected readonly isExpanded = signal(false);
  protected readonly currentLabel = computed(() =>
    this.current() === 'compte' ? 'Mon espace' : 'La démo',
  );
  protected readonly demoDescription = computed(() => {
    const endDay = this.demoEndDay();
    return endDay === undefined ? 'Données fictives' : `Données fictives, jusqu’au ${endDay}`;
  });

  protected toggle(): void {
    this.isExpanded.update((isExpanded) => !isExpanded);
    if (this.isExpanded()) this.opened.emit();
  }

  protected chooseAccount(): void {
    if (this.current() === 'compte') this.closeAndFocus();
    else this.accountRequested.emit();
  }

  protected chooseDemo(): void {
    if (this.current() === 'demo') this.closeAndFocus();
    else this.demoRequested.emit();
  }

  protected closeAndFocus(): void {
    if (!this.isExpanded()) return;
    this.isExpanded.set(false);
    this.trigger().nativeElement.focus();
  }

  /** Un clic ailleurs, ou Tab après le dernier bouton. */
  protected closeFromOutside(event: Event): void {
    const destination = event instanceof FocusEvent ? event.relatedTarget : event.target;
    // Sans destination, le focus quitte la fenêtre ou un bouton désactivé : le menu reste.
    if (!(destination instanceof Node)) return;
    if (!this.host.nativeElement.contains(destination)) this.isExpanded.set(false);
  }
}
