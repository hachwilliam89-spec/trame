import { demoScenarioImportV1 } from '@trame/shared/contracts/demo';
import { findColumn, locateInFile } from './locate-in-file';
import type { FileRefusal, ScenarioFileReading } from './scenario-file-reading';
import {
  README_SHEET,
  type RowNumbers,
  type ScenarioTable,
  TEMPLATE_SHEETS,
  TEMPLATE_VERSION,
  type TemplateSheet,
} from './scenario-template';
import { type SheetRow, readSheetRows } from './sheet-rows';
import type { Workbook } from './workbook';

type RowsByTable = Record<ScenarioTable, SheetRow[]>;
type ContractIssue = { path: readonly PropertyKey[]; message: string };

/** Message rendu par zod quand le contrat n'en a pas prévu : celui de la colonne prend sa place. */
const NO_CONTRACT_MESSAGE = '';

/**
 * Des cellules au contrat d'import. Le contrat juge seul les valeurs, ici comme dans l'API : une
 * cellule illisible devient `undefined`, qu'il refuse, et l'erreur est ramenée à sa cellule.
 */
export function convertWorkbook(workbook: Workbook): ScenarioFileReading {
  if (readTemplateVersion(workbook) !== TEMPLATE_VERSION) {
    return { kind: 'refused', reason: 'unknown-version' };
  }
  const rows = readAllRows(workbook);
  if ('reason' in rows) return rows;

  const candidate: Record<string, unknown> = { templateVersion: TEMPLATE_VERSION };
  for (const sheet of TEMPLATE_SHEETS) {
    candidate[sheet.table] = rows[sheet.table].map((row) => convertRow(sheet, row));
  }
  const result = demoScenarioImportV1.safeParse(candidate, { error: () => NO_CONTRACT_MESSAGE });
  const rowNumbers = rowNumbersOf(rows);
  if (result.success) return { kind: 'read', scenario: result.data, rowNumbers };

  return {
    kind: 'invalid',
    problems: result.error.issues.map((issue) => ({
      ...locateInFile(`#/${issue.path.map(String).join('/')}`, rowNumbers),
      message: correctionFor(issue, rows),
    })),
  };
}

function readTemplateVersion(workbook: Workbook): number | undefined {
  for (const [firstCell] of workbook.get(README_SHEET) ?? []) {
    const version = /^Version du modèle\s*:\s*(\d+)$/.exec(String(firstCell?.value).trim())?.[1];
    if (version !== undefined) return Number(version);
  }
  return undefined;
}

function readAllRows(workbook: Workbook): RowsByTable | FileRefusal {
  const rows: RowsByTable = {
    positions: [],
    shiftTemplates: [],
    employees: [],
    qualifications: [],
    needs: [],
    absences: [],
  };
  for (const sheet of TEMPLATE_SHEETS) {
    const sheetRows = readSheetRows(workbook, sheet);
    if ('reason' in sheetRows) return sheetRows;
    rows[sheet.table] = sheetRows;
  }
  return rows;
}

function convertRow({ columns }: TemplateSheet, row: SheetRow): Record<string, unknown> {
  const element: Record<string, unknown> = {};
  for (const { header, field, convert } of columns) {
    const cell = row.cells.get(header);
    const isReadable = cell !== undefined && !cell.hasFormula;
    setField(element, field, isReadable ? convert(cell.value) : undefined);
  }
  return element;
}

/** `break/startTime` crée l'objet `break` s'il n'existe pas encore. */
function setField(element: Record<string, unknown>, field: string, value: unknown): void {
  const [name = field, nestedName] = field.split('/');
  if (nestedName === undefined) {
    element[name] = value;
    return;
  }
  element[name] = { ...(element[name] as object | undefined), [nestedName]: value };
}

function rowNumbersOf(rows: RowsByTable): RowNumbers {
  return {
    positions: numbersOf(rows.positions),
    shiftTemplates: numbersOf(rows.shiftTemplates),
    employees: numbersOf(rows.employees),
    qualifications: numbersOf(rows.qualifications),
    needs: numbersOf(rows.needs),
    absences: numbersOf(rows.absences),
  };
}

function numbersOf(rows: readonly SheetRow[]): number[] {
  return rows.map(({ number }) => number);
}

function correctionFor({ path, message }: ContractIssue, rows: RowsByTable): string {
  const [table, rowIndex, ...fieldPath] = path;
  const sheet = TEMPLATE_SHEETS.find((candidate) => candidate.table === table);
  const column = sheet && findColumn(sheet, fieldPath.map(String).join('/'));
  if (sheet === undefined || column === undefined) {
    return message || 'Remplissez au moins une ligne de cette feuille.';
  }
  const cell = rows[sheet.table][Number(rowIndex)]?.cells.get(column.header);
  if (cell?.hasFormula) return 'Remplacez la formule par sa valeur.';
  return message || column.expectation;
}
