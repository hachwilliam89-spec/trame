import type { ScenarioFileReading } from './scenario-file-reading';
import { ScenarioFileReader } from './scenario-file-reader';

const READING: ScenarioFileReading = { kind: 'refused', reason: 'unknown-version' };

/** Un Worker sans navigateur : il garde le fichier reçu, et le test décide de sa réponse. */
class FakeWorker extends EventTarget {
  readonly received: unknown[] = [];
  isTerminated = false;

  postMessage(message: unknown): void {
    this.received.push(message);
  }

  terminate(): void {
    this.isTerminated = true;
  }

  answer(reading: ScenarioFileReading): void {
    this.dispatchEvent(new MessageEvent('message', { data: reading }));
  }
}

function setUp() {
  const worker = new FakeWorker();
  const startWorker = vi.fn(() => worker);
  return { worker, startWorker, reader: new ScenarioFileReader(startWorker) };
}

function fileOf(name: string, size = 10): File {
  return new File([new Uint8Array(size)], name);
}

describe('Lecture dans un processus séparé (US-096)', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('rend le résultat, puis arrête le processus', async () => {
    const { worker, reader } = setUp();
    const file = fileOf('equipe.XLSX');

    const reading = reader.read(file);
    worker.answer(READING);

    expect(await reading).toEqual(READING);
    expect(worker.received).toEqual([file]);
    expect(worker.isTerminated).toBe(true);
  });

  it.each(['equipe.xls', 'equipe.xlsm', 'equipe.csv', 'xlsx'])(
    'refuse %s sans l’ouvrir',
    async (name) => {
      const { startWorker, reader } = setUp();

      expect(await reader.read(fileOf(name))).toEqual({ kind: 'refused', reason: 'wrong-format' });
      expect(startWorker).not.toHaveBeenCalled();
    },
  );

  it('refuse un fichier de plus de 1 Mo sans l’ouvrir', async () => {
    const { startWorker, reader } = setUp();

    expect(await reader.read(fileOf('equipe.xlsx', 1_000_001))).toEqual({
      kind: 'refused',
      reason: 'too-large',
    });
    expect(startWorker).not.toHaveBeenCalled();
  });

  it('arrête un fichier trop long à lire après 5 secondes', async () => {
    const { worker, reader } = setUp();

    const reading = reader.read(fileOf('equipe.xlsx', 1_000_000));
    await vi.advanceTimersByTimeAsync(4_999);
    expect(worker.isTerminated).toBe(false);
    await vi.advanceTimersByTimeAsync(1);

    expect(await reading).toEqual({ kind: 'refused', reason: 'unreadable' });
    expect(worker.isTerminated).toBe(true);
  });

  it('dit que le fichier n’a pas pu être lu si le processus échoue', async () => {
    const { worker, reader } = setUp();

    const reading = reader.read(fileOf('equipe.xlsx'));
    worker.dispatchEvent(new Event('error'));

    expect(await reading).toEqual({ kind: 'refused', reason: 'unreadable' });
    expect(worker.isTerminated).toBe(true);
  });
});
