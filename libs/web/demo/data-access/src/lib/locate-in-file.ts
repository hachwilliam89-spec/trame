import {
  type RowNumbers,
  TEMPLATE_SHEETS,
  type TemplateColumn,
  type TemplateSheet,
} from './scenario-template';

/** Une place dans le fichier Excel. Sans ligne, l'erreur concerne la feuille entière. */
export interface FilePlace {
  sheet: string | undefined;
  row: number | undefined;
  column: string | undefined;
}

/** De l'adresse d'une donnée du contrat (`#/needs/1/position`) à sa cellule dans Excel. */
export function locateInFile(pointer: string, rowNumbers: RowNumbers): FilePlace {
  const [, table, index, ...fieldPath] = pointer.split('/');
  const sheet = TEMPLATE_SHEETS.find((candidate) => candidate.table === table);
  if (sheet === undefined) return { sheet: undefined, row: undefined, column: undefined };
  return {
    sheet: sheet.name,
    row: index === undefined ? undefined : rowNumbers[sheet.table][Number(index)],
    column: findColumn(sheet, fieldPath.join('/'))?.header,
  };
}

/** Une cellule de compétences porte plusieurs données : `requiredSkills/2` y ramène aussi. */
export function findColumn(sheet: TemplateSheet, fieldPath: string): TemplateColumn | undefined {
  return sheet.columns.find(
    ({ field }) => fieldPath === field || fieldPath.startsWith(`${field}/`),
  );
}
