import type { ScenarioFileReading } from './scenario-file-reading';

/** Ce que la lecture attend d'un `Worker` du navigateur. */
export type FileWorker = Pick<Worker, 'postMessage' | 'terminate' | 'addEventListener'>;

const MAX_FILE_BYTES = 1_000_000;
const MAX_READING_MILLISECONDS = 5_000;

const UNREADABLE: ScenarioFileReading = { kind: 'refused', reason: 'unreadable' };

/**
 * Lit le fichier choisi dans un processus séparé du navigateur. Une archive piégée, minuscule mais
 * énorme une fois ouverte, ne bloque donc pas la page : le processus est arrêté après 5 secondes.
 */
export class ScenarioFileReader {
  constructor(private readonly startWorker: () => FileWorker) {}

  async read(file: File): Promise<ScenarioFileReading> {
    if (!file.name.toLowerCase().endsWith('.xlsx')) {
      return { kind: 'refused', reason: 'wrong-format' };
    }
    if (file.size > MAX_FILE_BYTES) return { kind: 'refused', reason: 'too-large' };

    const worker = this.startWorker();
    let timeLimit: ReturnType<typeof setTimeout> | undefined;
    try {
      return await new Promise<ScenarioFileReading>((resolve) => {
        timeLimit = setTimeout(() => resolve(UNREADABLE), MAX_READING_MILLISECONDS);
        worker.addEventListener('message', ({ data }) => resolve(data as ScenarioFileReading));
        worker.addEventListener('error', () => resolve(UNREADABLE));
        worker.postMessage(file);
      });
    } finally {
      clearTimeout(timeLimit);
      worker.terminate();
    }
  }
}
