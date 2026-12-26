import { convertWorkbook } from './convert-workbook';
import type { ScenarioFileReading } from './scenario-file-reading';
import { readWorkbook, type Workbook } from './workbook';

/** Du contenu du fichier aux données d'import, ou à ce qu'il faut corriger. Rien n'est envoyé. */
export async function readScenarioFile(content: ArrayBuffer): Promise<ScenarioFileReading> {
  let workbook: Workbook;
  try {
    workbook = await readWorkbook(content);
  } catch (error) {
    return { kind: 'refused', reason: isLegacyWorkbook(error) ? 'wrong-format' : 'unreadable' };
  }
  return convertWorkbook(workbook);
}

/** Un ancien fichier `.xls` renommé en `.xlsx` : le visiteur doit savoir que c'est le format. */
function isLegacyWorkbook(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'XLS_FILE_NOT_SUPPORTED';
}
