/**
 * Forme sous laquelle deux noms saisis dans le fichier désignent la même ligne. Un tableur se
 * remplit à la main : une majuscule ou une espace en trop ne crée ni doublon ni nom inconnu.
 */
export function comparableName(name: string): string {
  return name.trim().normalize('NFC').toLocaleLowerCase('fr');
}

/** Forme comparable d'une ligne désignée par deux noms : un créneau et un poste, par exemple. */
export function comparablePair(first: string, second: string): string {
  return JSON.stringify([comparableName(first), comparableName(second)]);
}

export function comparableNames(names: readonly string[]): ReadonlySet<string> {
  return new Set(names.map(comparableName));
}
