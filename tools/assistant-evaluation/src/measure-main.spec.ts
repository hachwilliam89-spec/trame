import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const entry = fileURLToPath(new URL('./measure-main.ts', import.meta.url));

function run(...args: string[]) {
  const environment = { ...process.env, TYPESAFE_API_KEY: '', MISTRAL_API_KEY: '' };
  return spawnSync(process.execPath, ['--import', 'tsx', entry, ...args], {
    encoding: 'utf8',
    env: environment,
  });
}

describe('commande measure', () => {
  it.each([
    { model: 'jev', variable: 'TYPESAFE_API_KEY' },
    { model: 'mistral', variable: 'MISTRAL_API_KEY' },
  ])('s’arrête avant tout appel sans la clé $variable', ({ model, variable }) => {
    const result = run(model, 'calibration');

    expect(result.status).toBe(1);
    expect(result.stderr).toContain(variable);
  });

  it.each([[['gpt', 'calibration']], [['jev', 'all']], [[]]])(
    'explique une demande invalide : %j',
    (args) => {
      const result = run(...args);

      expect(result.status).toBe(1);
      expect(result.stderr).toContain('Usage : measure');
    },
  );
});
