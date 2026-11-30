/** Sans accents ni majuscules : « ines » trouve Inès. */
function searchable(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim();
}

/** Une recherche vide garde toute l'équipe. */
export function matchesEmployee(name: string, query: string): boolean {
  const wanted = searchable(query);
  if (wanted === '') return true;
  return searchable(name).includes(wanted);
}

/** Ce que la recherche annonce aux lecteurs d'écran. */
export function foundLabel(count: number): string {
  if (count === 0) return 'Aucun salarié';
  if (count === 1) return '1 salarié';
  return `${count} salariés`;
}
