import { comparableName } from './comparable-name';

/** Une faute pour quatre lettres : « Caristes » rappelle « Cariste », « Gare » pas « Quai ». */
const LETTERS_PER_TYPO = 4;

/** Le nom que l'auteur du fichier voulait sans doute écrire, ou rien si aucun ne ressemble. */
export function closestName(name: string, candidates: readonly string[]): string | undefined {
  let closest: string | undefined;
  let fewestTypos = Math.floor(name.trim().length / LETTERS_PER_TYPO);
  for (const candidate of candidates) {
    const typos = countTypos(comparableName(name), comparableName(candidate));
    const isCloser = closest === undefined ? typos <= fewestTypos : typos < fewestTypos;
    if (isCloser) {
      closest = candidate.trim();
      fewestTypos = typos;
    }
  }
  return closest;
}

/**
 * Distance de Levenshtein : lettres à ajouter, retirer ou remplacer pour passer d'un nom à l'autre.
 * `previousRow[j]` compte les fautes entre le début déjà lu de `source` et les `j` premières
 * lettres de `target`.
 */
function countTypos(source: string, target: string): number {
  let previousRow = Array.from({ length: target.length + 1 }, (_, index) => index);
  for (const [sourceIndex, sourceLetter] of Array.from(source).entries()) {
    const row = [sourceIndex + 1];
    for (const [targetIndex, targetLetter] of Array.from(target).entries()) {
      const replaced = valueAt(previousRow, targetIndex) + (sourceLetter === targetLetter ? 0 : 1);
      const removed = valueAt(previousRow, targetIndex + 1) + 1;
      const added = valueAt(row, targetIndex) + 1;
      row.push(Math.min(replaced, removed, added));
    }
    previousRow = row;
  }
  return valueAt(previousRow, Array.from(target).length);
}

function valueAt(row: readonly number[], index: number): number {
  return row[index] ?? Number.POSITIVE_INFINITY;
}
