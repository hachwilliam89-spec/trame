import readExcelFile from 'read-excel-file/universal-single-thread';

export type CellValue = string | number | boolean | Date | null;

export interface Cell {
  value: CellValue;
  hasFormula: boolean;
}

/** Les cellules de chaque feuille, par nom de feuille, puis par ligne et par colonne. */
export type Workbook = ReadonlyMap<string, readonly (readonly Cell[])[]>;

/**
 * Seul point de contact avec la bibliothèque. Sa variante `universal-single-thread` ne crée aucun
 * processus : les autres en ouvrent depuis une adresse `blob:`, que la CSP refuse.
 */
export async function readWorkbook(content: ArrayBuffer): Promise<Workbook> {
  const sheets = await readExcelFile(content, { detailed: true });
  const workbook = new Map<string, readonly (readonly Cell[])[]>();
  for (const { sheet, cells } of sheets) {
    const rows = cells.map((row) =>
      row.map(({ value, formula }) => ({ value, hasFormula: formula !== undefined })),
    );
    workbook.set(sheet, rows);
  }
  return workbook;
}
