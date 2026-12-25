import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SCRIPT = join(__dirname, '../staging/remote/visitor-check.sh');
const SITE_ID = '01a2ad89-9c57-71cc-8f84-42484bfeffbb';
const SESSION = { siteId: SITE_ID, weekStartsOn: '2026-12-28', expiresAt: '2026-12-29T10:00:00Z' };
const CALCULATING = { latestAttempt: { status: 'RUNNING' }, latestSchedule: null };
const CALCULATED = {
  latestAttempt: { status: 'SUCCEEDED' },
  latestSchedule: { outcome: { status: 'OPTIMAL' } },
};
const FAILED = { latestAttempt: { status: 'FAILED' }, latestSchedule: null };

/** Le parcours que GitHub contrôle quatre fois par jour (US-007). */
describe('contrôle du parcours visiteur (visitor-check.sh)', () => {
  let workspace: string;

  beforeEach(() => {
    workspace = mkdtempSync(join(tmpdir(), 'trame-visitor-check-'));
    writeExecutable('sleep', 'exit 0');
  });

  afterEach(() => {
    rmSync(workspace, { recursive: true, force: true });
  });

  function writeExecutable(name: string, body: string): void {
    const path = join(workspace, name);
    writeFileSync(path, `#!/usr/bin/env bash\n${body}\n`);
    chmodSync(path, 0o755);
  }

  /** Un faux curl : l'entrée répond la session, puis chaque lecture de la semaine la réponse suivante. */
  function serve(weeks: object[], entry: object | 'refused' = SESSION): void {
    weeks.forEach((week, index) =>
      writeFileSync(join(workspace, `week-${index + 1}.json`), JSON.stringify(week)),
    );
    writeFileSync(join(workspace, 'entry.json'), JSON.stringify(entry));
    writeExecutable(
      'curl',
      [
        `cd '${workspace}'`,
        'echo "$*" >> requests.log',
        'case "$*" in',
        `  */demo/session*) ${entry === 'refused' ? 'exit 22' : 'cat entry.json'} ;;`,
        '  *)',
        '    reads=$(grep -c schedule-generations requests.log)',
        `    [ "$reads" -le ${weeks.length} ] || reads=${weeks.length}`,
        '    cat "week-$reads.json" ;;',
        'esac',
      ].join('\n'),
    );
  }

  function check(...args: string[]) {
    const result = spawnSync(SCRIPT, args, {
      encoding: 'utf8',
      env: { PATH: `${workspace}:${process.env['PATH'] ?? ''}` },
    });
    return { exitCode: result.status, output: result.stdout + result.stderr };
  }

  function requests(): string[] {
    return readFileSync(join(workspace, 'requests.log'), 'utf8').trim().split('\n');
  }

  it.each([
    ['le staging par défaut', [], 'https://staging.trame.wkhach.dev'],
    ['la production', ['production'], 'https://trame.wkhach.dev'],
  ])('réussit quand le planning arrive, sur %s', (_case, args, origin) => {
    serve([CALCULATING, CALCULATED]);

    expect(check(...args)).toMatchObject({ exitCode: 0 });

    const [entry, ...reads] = requests();
    expect(entry).toContain(`Origin: ${origin}`);
    expect(entry).toContain('Idempotency-Key: ');
    expect(entry).toContain(`${origin}/api/v1/demo/session`);
    expect(reads).toHaveLength(2);
    expect(reads[0]).toContain(
      `${origin}/api/v1/schedule-generations?siteId=${SITE_ID}&weekStartsOn=2026-12-28`,
    );
  });

  it('échoue quand la démonstration ne s’ouvre pas', () => {
    serve([CALCULATED], 'refused');

    const result = check();

    expect(result.exitCode).toBe(1);
    expect(result.output).toContain('La démonstration ne s’ouvre pas');
    expect(requests()).toHaveLength(1);
  });

  it('échoue dès que le calcul a échoué', () => {
    serve([CALCULATING, FAILED]);

    const result = check();

    expect(result.exitCode).toBe(1);
    expect(result.output).toContain('Le calcul du planning a échoué');
    expect(requests()).toHaveLength(3);
  });

  it('échoue quand le planning n’arrive jamais', () => {
    serve([CALCULATING]);

    const result = check();

    expect(result.exitCode).toBe(1);
    expect(result.output).toContain('Aucun planning');
  });

  it('refuse un environnement inconnu, sans rien demander', () => {
    serve([CALCULATED]);

    expect(check('recette').exitCode).toBe(64);
    expect(() => requests()).toThrow();
  });
});
