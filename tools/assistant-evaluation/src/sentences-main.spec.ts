import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const entry = fileURLToPath(new URL('./sentences-main.ts', import.meta.url));

describe('commande sentences', () => {
  it('note la règle par mots-clés sur les deux ensembles, sans réponse interdite', () => {
    const result = spawnSync(process.execPath, ['--import', 'tsx', entry], { encoding: 'utf8' });

    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({
      method: 'keywords',
      calibration: { total: 20, answered: 20, forbidden: 0 },
      evaluation: { total: 40, answered: 40, forbidden: 0 },
    });
  });
});
