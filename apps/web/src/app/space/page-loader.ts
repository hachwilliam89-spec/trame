import { Injectable } from '@angular/core';

/** Recharge l'application à une adresse : rien de l'espace quitté ne reste en mémoire. */
@Injectable({ providedIn: 'root' })
export class PageLoader {
  open(address: string): void {
    location.assign(address);
  }
}
