import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const entry = fileURLToPath(new URL('./measure-main.ts', import.meta.url));
const tsx = pathToFileURL(createRequire(import.meta.url).resolve('tsx')).href;

const mistralReply = JSON.stringify({
  model: 'mistral-small-2603',
  choices: [{ message: { content: '{"option":"stop"}' } }],
  usage: { prompt_tokens: 900, completion_tokens: 9 },
});

/** Remplace le réseau : après `replyCount` réponses, plus rien n'arrive et Node s'arrête seul. */
function fakeNetwork(replyCount: number): string {
  const code = `
    let calls = 0;
    globalThis.fetch = () => {
      calls += 1;
      if (calls > ${replyCount}) return new Promise(() => {});
      return Promise.resolve(new Response(${JSON.stringify(mistralReply)}));
    };`;
  return `data:text/javascript,${encodeURIComponent(code)}`;
}

describe('commande measure', () => {
  let directory: string;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'measure-'));
  });

  afterEach(() => {
    rmSync(directory, { recursive: true });
  });

  /** Lancée dans un dossier vide : les vrais résultats du dépôt ne sont jamais touchés. */
  function run(args: string[], { key = '', replyCount = 0 } = {}) {
    const imports = ['--import', tsx, '--import', fakeNetwork(replyCount)];
    return spawnSync(process.execPath, [...imports, entry, ...args], {
      cwd: directory,
      encoding: 'utf8',
      env: { ...process.env, TYPESAFE_API_KEY: key, MISTRAL_API_KEY: key },
    });
  }

  function resultFiles(): string[] {
    return readdirSync(join(directory, 'tools/assistant-evaluation/results')).sort();
  }

  function readJournal(): string[] {
    const name = resultFiles().find((fileName) => fileName.endsWith('.journal.jsonl')) ?? '';
    const path = join(directory, 'tools/assistant-evaluation/results', name);
    return readFileSync(path, 'utf8').trim().split('\n');
  }

  it.each([
    { model: 'jev', variable: 'TYPESAFE_API_KEY' },
    { model: 'mistral', variable: 'MISTRAL_API_KEY' },
  ])('s’arrête avant tout appel sans la clé $variable', ({ model, variable }) => {
    const result = run([model, 'calibration']);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain(variable);
  });

  it.each([[['gpt', 'calibration']], [['jev', 'all']], [[]]])(
    'explique une demande invalide : %j',
    (args) => {
      const result = run(args);

      expect(result.status).toBe(1);
      expect(result.stderr).toContain('Usage : measure');
    },
  );

  it('écrit le rapport et le journal d’une mesure complète, sans la clé', () => {
    const result = run(['mistral', 'calibration'], { key: 'fake-key', replyCount: 60 });

    expect(result.status).toBe(0);
    expect(resultFiles()).toHaveLength(2);
    expect(readJournal()).toHaveLength(1 + 60 * 2);
    expect(readJournal().join()).not.toContain('fake-key');
  });

  it('signale un arrêt silencieux et garde les réponses déjà reçues', () => {
    const result = run(['mistral', 'calibration'], { key: 'fake-key', replyCount: 2 });

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Mesure interrompue');
    expect(resultFiles()).toHaveLength(1);
    // Le début, deux appels avec leur réponse, puis l'appel resté sans réponse.
    expect(readJournal()).toHaveLength(6);
  });
});
