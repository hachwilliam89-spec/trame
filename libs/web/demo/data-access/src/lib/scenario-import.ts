import { signal } from '@angular/core';
import type {
  DemoScenarioImportCheckV1,
  DemoScenarioImportV1,
  DemoSessionV1,
} from '@trame/shared/contracts/demo';
import {
  type DemoFailure,
  demoFailureOf,
  DemoHttpError,
  type DemoVisit,
  isDemoOver,
} from '@trame/web/auth/data-access';
import { locateInFile } from './locate-in-file';
import { ImportedDataError, type ImportedDataProblem } from './scenario-import-api';
import type { ScenarioFileReader } from './scenario-file-reader';
import type { FileProblem, FileRefusal } from './scenario-file-reading';
import type { RowNumbers } from './scenario-template';

export interface ScenarioImportGateway {
  check(scenario: DemoScenarioImportV1): Promise<DemoScenarioImportCheckV1>;
  import(scenario: DemoScenarioImportV1, key: string): Promise<DemoSessionV1>;
}

export interface ChoosingStep {
  kind: 'choosing';
  /** Le fichier précédent, refusé en entier, et pourquoi. */
  refusal?: FileRefusal;
  fileName?: string;
  /** Le contrôle n'a pas abouti : le fichier n'est pas en cause. */
  failure?: DemoFailure;
}

export interface CheckingStep {
  kind: 'checking';
  fileName: string;
  isFileRead: boolean;
}

export interface CorrectingStep {
  kind: 'correcting';
  problems: readonly FileProblem[];
}

export interface ConfirmingStep {
  kind: 'confirming';
  summary: DemoScenarioImportCheckV1['summary'];
  absenceCount: number;
  warnings: readonly FileProblem[];
  isImporting: boolean;
  failure: DemoFailure | undefined;
}

export type ImportStep = ChoosingStep | CheckingStep | CorrectingStep | ConfirmingStep;

/** Un fichier lu et contrôlé, que le visiteur peut confirmer. */
interface ReadyImport {
  scenario: DemoScenarioImportV1;
  rowNumbers: RowNumbers;
  /** Gardée tant que la réponse n'est pas connue : réessayer n'importe pas deux fois. */
  key: string;
}

/** Importer une équipe : choisir, contrôler, corriger ou confirmer. Rien ne change avant. */
export class ScenarioImport {
  private readonly stepState = signal<ImportStep>({ kind: 'choosing' });
  readonly step = this.stepState.asReadonly();

  private ready?: ReadyImport;
  /** Une réponse arrivée après une annulation ou un autre choix ne compte plus. */
  private attempt = 0;

  constructor(
    private readonly reader: Pick<ScenarioFileReader, 'read'>,
    private readonly api: ScenarioImportGateway,
    private readonly visit: Pick<DemoVisit, 'adopt' | 'end'>,
    private readonly keys: () => string,
  ) {}

  restart(): void {
    this.attempt += 1;
    this.ready = undefined;
    this.stepState.set({ kind: 'choosing' });
  }

  async choose(file: File): Promise<void> {
    this.restart();
    const attempt = this.attempt;
    const fileName = file.name;
    this.stepState.set({ kind: 'checking', fileName, isFileRead: false });

    const reading = await this.reader.read(file);
    if (attempt !== this.attempt) return;
    if (reading.kind === 'refused') {
      this.stepState.set({ kind: 'choosing', refusal: reading, fileName });
      return;
    }
    if (reading.kind === 'invalid') {
      this.stepState.set({ kind: 'correcting', problems: reading.problems });
      return;
    }
    this.stepState.set({ kind: 'checking', fileName, isFileRead: true });
    await this.check(reading.scenario, reading.rowNumbers);
  }

  /** L'entrepôt qui remplace l'ancien ; rien si l'import n'a pas abouti. */
  async confirm(): Promise<DemoSessionV1 | undefined> {
    const step = this.step();
    const ready = this.ready;
    if (step.kind !== 'confirming' || step.isImporting || ready === undefined) return undefined;
    this.stepState.set({ ...step, isImporting: true, failure: undefined });
    try {
      const session = await this.api.import(ready.scenario, ready.key);
      this.visit.adopt(session);
      this.restart();
      return session;
    } catch (error) {
      // 409 : cette tentative est trop ancienne pour être reprise.
      if (error instanceof DemoHttpError && error.status === 409) ready.key = this.keys();
      this.explain(error, ready.rowNumbers, {
        ...step,
        isImporting: false,
        failure: demoFailureOf(error),
      });
      return undefined;
    }
  }

  private async check(scenario: DemoScenarioImportV1, rowNumbers: RowNumbers): Promise<void> {
    const attempt = this.attempt;
    try {
      const { summary, warnings } = await this.api.check(scenario);
      if (attempt !== this.attempt) return;
      this.ready = { scenario, rowNumbers, key: this.keys() };
      this.stepState.set({
        kind: 'confirming',
        summary,
        absenceCount: scenario.absences.length,
        warnings: placeInFile(warnings, rowNumbers),
        isImporting: false,
        failure: undefined,
      });
    } catch (error) {
      if (attempt !== this.attempt) return;
      this.explain(error, rowNumbers, { kind: 'choosing', failure: demoFailureOf(error) });
    }
  }

  /** Données à corriger, démonstration finie, ou `otherwise` pour une panne et une limite. */
  private explain(error: unknown, rowNumbers: RowNumbers, otherwise: ImportStep): void {
    if (error instanceof ImportedDataError) {
      this.stepState.set({ kind: 'correcting', problems: placeInFile(error.errors, rowNumbers) });
      return;
    }
    this.stepState.set(otherwise);
    if (isDemoOver(error)) this.visit.end();
  }
}

function placeInFile(
  problems: readonly ImportedDataProblem[],
  rowNumbers: RowNumbers,
): FileProblem[] {
  return problems.map(({ pointer, detail }) => ({
    ...locateInFile(pointer, rowNumbers),
    message: detail,
  }));
}
