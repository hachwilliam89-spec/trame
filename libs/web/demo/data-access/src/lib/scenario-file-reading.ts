import type { DemoScenarioImportV1 } from '@trame/shared/contracts/demo';
import type { FilePlace } from './locate-in-file';
import type { RowNumbers } from './scenario-template';

/** Un point à corriger, là où le visiteur le trouve dans Excel. */
export interface FileProblem extends FilePlace {
  message: string;
}

/** Le fichier entier est refusé : aucune cellule n'est en cause. */
export type FileRefusal =
  | { kind: 'refused'; reason: 'wrong-format' | 'too-large' | 'unreadable' | 'unknown-version' }
  | { kind: 'refused'; reason: 'missing-sheet'; sheet: string }
  | { kind: 'refused'; reason: 'missing-column'; sheet: string; column: string };

/** `rowNumbers` sert à situer les erreurs que l'API trouvera ensuite. */
export type ScenarioFileReading =
  | { kind: 'read'; scenario: DemoScenarioImportV1; rowNumbers: RowNumbers }
  | { kind: 'invalid'; problems: FileProblem[] }
  | FileRefusal;
