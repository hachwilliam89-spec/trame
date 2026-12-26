/**
 * Repère d'un salarié pour un assistant : son rang dans la liste, à la place de son nom. La liste
 * suit l'ordre de création : le repère ne change pas tant que le scénario n'est pas remplacé.
 */
export function employeeReference(index: number): string {
  return `S${String(index + 1).padStart(2, '0')}`;
}
