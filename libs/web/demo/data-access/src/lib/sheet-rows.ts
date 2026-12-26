import type { FileRefusal } from './scenario-file-reading';
import type { TemplateSheet } from './scenario-template';
import type { Cell, Workbook } from './workbook';

/** Une ligne remplie : son numéro dans Excel, et ses cellules par titre de colonne. */
export interface SheetRow {
  number: number;
  cells: ReadonlyMap<string, Cell>;
}

const EMPTY_CELL: Cell = { value: null, hasFormula: false };

/** Les lignes remplies d'une feuille. Les colonnes que le modèle ne connaît pas sont ignorées. */
export function readSheetRows(
  workbook: Workbook,
  { name, columns }: TemplateSheet,
): SheetRow[] | FileRefusal {
  const sheet = workbook.get(name);
  if (sheet === undefined) return { kind: 'refused', reason: 'missing-sheet', sheet: name };

  const [headerRow = [], ...dataRows] = sheet;
  const headers = headerRow.map(({ value }) => comparableHeader(String(value)));
  const columnIndexes = new Map<string, number>();
  for (const { header } of columns) {
    const columnIndex = headers.indexOf(comparableHeader(header));
    if (columnIndex === -1) {
      return { kind: 'refused', reason: 'missing-column', sheet: name, column: header };
    }
    columnIndexes.set(header, columnIndex);
  }
  return dataRows
    .map((row, index) => ({ number: index + 2, cells: pickCells(row, columnIndexes) }))
    .filter(isFilled);
}

function pickCells(
  row: readonly Cell[],
  columnIndexes: ReadonlyMap<string, number>,
): Map<string, Cell> {
  const cells = new Map<string, Cell>();
  for (const [header, columnIndex] of columnIndexes) {
    cells.set(header, row[columnIndex] ?? EMPTY_CELL);
  }
  return cells;
}

function isFilled({ cells }: SheetRow): boolean {
  return [...cells.values()].some(({ value, hasFormula }) => value !== null || hasFormula);
}

/** Excel peut remplacer l'apostrophe droite par une apostrophe courbe. */
function comparableHeader(header: string): string {
  return header.normalize('NFC').trim().toLowerCase().replaceAll('’', "'");
}
