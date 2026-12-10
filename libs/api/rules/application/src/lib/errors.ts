/**
 * Site absent, ou d'une autre organisation : les deux cas sont indiscernables pour l'appelant
 * (AGENTS.md, règle 9), qui ne doit pas apprendre qu'un site existe ailleurs.
 */
export class SiteNotFoundError extends Error {
  constructor() {
    super('Site introuvable.');
    this.name = 'SiteNotFoundError';
  }
}
