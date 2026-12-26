import { Location } from '@angular/common';
import { computed, inject, Injectable } from '@angular/core';
import { isActive, type IsActiveMatchOptions, Router } from '@angular/router';

/** Les mentions légales, et la demande d'un assistant : sans compte ni démonstration ouverte. */
const PUBLIC_ADDRESSES = ['/mentions-legales', '/autoriser'];

const WITH_SUBPAGES: IsActiveMatchOptions = {
  paths: 'subset',
  queryParams: 'ignored',
  matrixParams: 'ignored',
  fragment: 'ignored',
};

export function isAuthorizationAddress(path: string): boolean {
  return path.startsWith('/autoriser/');
}

/** Dit si la page demandée se lit sans session. Toute autre page en demande une. */
@Injectable({ providedIn: 'root' })
export class PublicPages {
  private readonly router = inject(Router);
  private readonly opensOnPublicPage = isPublicAddress(inject(Location).path());
  private readonly activePages = PUBLIC_ADDRESSES.map((address) =>
    isActive(address, this.router, WITH_SUBPAGES),
  );

  /** Avant la fin de la première navigation, seule l'adresse dit quelle page s'ouvre. */
  readonly isOpen = computed(() => {
    const isFirstPageOpening = this.router.lastSuccessfulNavigation() === null;
    if (isFirstPageOpening && this.opensOnPublicPage) return true;
    return this.activePages.some((isPageActive) => isPageActive());
  });
}

function isPublicAddress(address: string): boolean {
  const [path = ''] = address.split('?');
  return PUBLIC_ADDRESSES.some((page) => path === page || path.startsWith(`${page}/`));
}
