import { Injectable, signal } from '@angular/core';
import type { AbsenceReasonV1 } from '@trame/shared/contracts/staff';

/** Une absence d'un jour entier, proposée dans la fiche ; rien n'est enregistré. */
export interface SuggestedAbsence {
  employeeId: string;
  /** Date ISO, dans le calendrier du site. */
  day: string;
  reason: AbsenceReasonV1;
}

/**
 * Le panneau « Modifier le scénario » : ouvert ou non, et ce que sa fiche d'absence propose. Cet
 * état est hors de la page Planning pour qu'un guide puisse ouvrir et préparer le panneau (US-097).
 */
@Injectable({ providedIn: 'root' })
export class ScenarioEditing {
  private readonly panelOpenState = signal(false);
  private readonly suggestedAbsenceState = signal<SuggestedAbsence | undefined>(undefined);

  readonly isPanelOpen = this.panelOpenState.asReadonly();
  readonly suggestedAbsence = this.suggestedAbsenceState.asReadonly();

  openPanel(): void {
    this.panelOpenState.set(true);
  }

  closePanel(): void {
    this.panelOpenState.set(false);
  }

  suggestAbsence(absence: SuggestedAbsence | undefined): void {
    this.suggestedAbsenceState.set(absence);
  }
}
