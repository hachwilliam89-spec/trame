import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import {
  FakeStagingHost,
  PRODUCTION_ISSUER,
  PRODUCTION_URL,
  PUBLIC_URL,
} from './lib/fake-staging-host';

/**
 * Promotion en production par `deploy.sh --environment production` (US-005 C, #39, ADR-0041), sur
 * le même banc que `staging-deploy.spec.ts`, qui couvre le déroulé commun aux deux environnements.
 */
const SCENARIO_TIMEOUT_MILLISECONDS = 30_000;

describe('promotion en production', { timeout: SCENARIO_TIMEOUT_MILLISECONDS }, () => {
  let host: FakeStagingHost;

  beforeEach(() => {
    host = new FakeStagingHost();
  });

  afterEach(() => {
    host.dispose();
  });

  /** Une version publiée et en service sur le staging, donc prête à être promue. */
  function versionOnStaging(label: string): string {
    const commit = host.publishedVersion(label);
    expect(host.deploy(commit).exitCode).toBe(0);
    host.forgetCalls();
    return commit;
  }

  function stagingFilesAreUntouched(commit: string): void {
    expect(host.recordedVersion('current')).toBe(commit);
    expect(host.backups()).toHaveLength(1);
  }

  it('met en production la version du staging, avec les mêmes digests', () => {
    const commit = versionOnStaging('A');

    const run = host.deployToProduction(commit);

    expect(run.stderr).toBe('');
    expect(run.exitCode).toBe(0);
    expect(run.stdout).toContain(`Version ${commit} en service en production.`);
    expect(host.recordedVersion('current', 'production')).toBe(commit);
    for (const call of host.composeCalls()) {
      expect(call.project).toBe('trame-production');
      expect(call.file).toBe(
        host.environmentPath(
          'production',
          'releases',
          commit,
          'infra',
          'compose',
          'production.yml',
        ),
      );
    }
    for (const { digests } of host.interpolatedDigests()) {
      expect(digests).toEqual(host.digestVariables(commit));
    }
    stagingFilesAreUntouched(commit);
  });

  it('sauvegarde trame_production, dans le dossier de la production', () => {
    const commit = versionOnStaging('A');

    host.deployToProduction(commit);

    const backups = host.backups('production');
    expect(backups).toHaveLength(1);
    expect(backups[0]).toContain('/trame_production-');
    const dump = host.calls('docker').find((call) => call[1] === 'exec');
    expect(dump).toContain('trame_production');
    expect(dump).not.toContain('trame_staging');
  });

  it('contrôle l’adresse publique et l’émetteur de la production', () => {
    const commit = versionOnStaging('A');

    host.deployToProduction(commit);

    const urls = host.calls('curl').map((call) => call[call.length - 1]);
    expect(urls).toEqual([
      `${PRODUCTION_URL}/health`,
      `${PRODUCTION_URL}/api/v1/health/ready`,
      `${PRODUCTION_URL}/api/v1/sites`,
      `${PRODUCTION_ISSUER}/.well-known/openid-configuration`,
    ]);
  });

  it('refuse une version publiée qui n’est pas en service sur le staging, sans rien toucher', () => {
    const onStaging = versionOnStaging('A');
    const neverTried = host.publishedVersion('B');

    const run = host.deployToProduction(neverTried);

    expect(run.exitCode).toBe(1);
    expect(run.stderr).toContain(`${neverTried} n'est pas la version en service sur le staging`);
    expect(run.stderr).toContain(onStaging);
    expect(host.calls('docker')).toEqual([]);
    expect(host.recordedVersion('current', 'production')).toBeUndefined();
  });

  it('refuse une promotion quand le staging n’a aucune version en service', () => {
    const run = host.deployToProduction(host.publishedVersion('A'));

    expect(run.exitCode).toBe(1);
    expect(run.stderr).toContain('version en service sur le staging (aucune)');
    expect(host.calls('docker')).toEqual([]);
  });

  it('refuse une promotion quand une bascule du staging s’est interrompue', () => {
    const commit = versionOnStaging('A');
    writeFileSync(host.releasesPath('attempt-restore-point'), `${commit}\n`);

    const run = host.deployToProduction(commit);

    expect(run.exitCode).toBe(3);
    expect(run.stderr).toContain('état du staging est incertain');
    expect(host.calls('docker')).toEqual([]);
  });

  it('revient à la version précédente de la production, même si le staging a avancé', () => {
    const first = versionOnStaging('A');
    host.deployToProduction(first);
    const second = versionOnStaging('B');
    host.deployToProduction(second);
    const third = versionOnStaging('C');

    const run = host.deployToProduction('--rollback');

    expect(run.exitCode).toBe(0);
    expect(host.recordedVersion('current', 'production')).toBe(first);
    expect(host.recordedVersion('previous', 'production')).toBe(second);
    expect(host.recordedVersion('current')).toBe(third);
  });

  it('remet en service l’ancienne version si l’adresse de production ne répond plus', () => {
    const first = versionOnStaging('A');
    host.deployToProduction(first);
    const second = versionOnStaging('B');
    host.publicAddressRespondsWhileServing(second, `${PRODUCTION_URL}/health`, {
      status: 502,
      contentType: 'text/plain',
    });

    const run = host.deployToProduction(second);

    expect(run.exitCode).toBe(1);
    expect(run.stderr).toContain(`${first} de nouveau en service`);
    expect(host.recordedVersion('current', 'production')).toBe(first);
    expect(host.recordedVersion('current')).toBe(second);
  });

  it('a son propre verrou, et ne contrôle jamais l’adresse du staging', () => {
    const commit = versionOnStaging('A');

    host.deployToProduction(commit);

    expect(existsSync(host.environmentPath('production', 'deploy.lock'))).toBe(true);
    const urls = host.calls('curl').map((call) => call[call.length - 1] ?? '');
    expect(urls.filter((url) => url.startsWith(PUBLIC_URL))).toEqual([]);
  });

  it.each([
    ['un environnement inconnu', ['--environment', 'recette', 'a'.repeat(40)]],
    ['un environnement sans version', ['--environment', 'production']],
    ['un environnement sans nom', ['--environment']],
  ])('refuse %s', (_case, args) => {
    mkdirSync(host.environmentPath('production', 'releases'), { recursive: true });

    const run = host.deploy(...args);

    expect(run.exitCode).toBe(2);
    expect(host.calls('docker')).toEqual([]);
  });
});
