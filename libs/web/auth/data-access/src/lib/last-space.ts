type SpaceStorage = Pick<Storage, 'getItem' | 'setItem'>;

/**
 * - `demo-compte` : la démonstration, ouverte par une personne qui a un compte ;
 * - `accueil` : après une déconnexion ;
 * - `sortie` : déconnexion demandée depuis la démonstration, session du compte encore à fermer.
 */
export type Space = 'compte' | 'demo' | 'demo-compte' | 'accueil' | 'sortie';

const LAST_SPACE_KEY = 'trame.espace';
const SPACES: readonly Space[] = ['compte', 'demo', 'demo-compte', 'accueil', 'sortie'];

/**
 * Le dernier espace ouvert dans ce navigateur : un seul mot, sans jeton ni identité (ADR-0043).
 * Sans stockage, l'application s'ouvre comme pour un visiteur.
 */
export class LastSpace {
  constructor(private readonly storage: () => SpaceStorage) {}

  read(): Space | undefined {
    try {
      const stored = this.storage().getItem(LAST_SPACE_KEY);
      return SPACES.find((space) => space === stored);
    } catch {
      return undefined;
    }
  }

  remember(space: Space): void {
    try {
      this.storage().setItem(LAST_SPACE_KEY, space);
    } catch {
      // Navigation privée ou stockage refusé : le choix ne survit pas au rechargement.
    }
  }
}
