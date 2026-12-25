import {
  type DeployedStackConfig,
  exampleVariables,
  resolvedStackConfig,
} from './lib/deployed-stacks';

/**
 * Stack de production (US-005 C, #39, ADR-0041), vérifiée sur la configuration que Docker
 * appliquerait. `deployed-stacks.spec.ts` porte la politique du staging ; la production la reprend
 * à l'identique, à ses noms et à la démonstration près.
 */
describe('stack de production (US-005 C)', () => {
  let production: DeployedStackConfig;
  let staging: DeployedStackConfig;

  beforeAll(async () => {
    production = await resolvedStackConfig('production');
    staging = await resolvedStackConfig('staging');
  });

  /** La configuration du staging, renommée pour la production. */
  function stagingRenamedForProduction(): DeployedStackConfig {
    const renamed = JSON.stringify(staging)
      .replaceAll('staging.trame.wkhach.dev', 'trame.wkhach.dev')
      .replaceAll('trame-staging', 'trame-production')
      .replaceAll('"staging":', '"production":');
    return JSON.parse(renamed) as DeployedStackConfig;
  }

  it('reprend le staging à l’identique, aux noms et à la démonstration près', () => {
    const expected = stagingRenamedForProduction();
    const expectedApi = expected.services['api']?.environment ?? {};
    const expectedWeb = expected.services['web']?.environment ?? {};
    delete expectedApi['DEMO_ORIGIN'];
    expectedWeb['WEB_DEMO_OPEN'] = 'false';

    expect(production).toEqual(expected);
  });

  it('reste fermée au public : la démonstration n’est ouverte ni dans l’API ni dans le front', () => {
    expect(production.services['api']?.environment).not.toHaveProperty('DEMO_ORIGIN');
    expect(production.services['web']?.environment?.['WEB_DEMO_OPEN']).toBe('false');
  });

  it('ne partage avec le staging que les réseaux de données, d’authentification et edge', () => {
    const stagingNetworks = Object.values(staging.networks).map((network) => network.name);
    const productionNetworks = Object.values(production.networks).map((network) => network.name);
    const shared = productionNetworks.filter((name) => stagingNetworks.includes(name));

    expect(shared.sort()).toEqual(['edge', 'trame-auth', 'trame-data']);
    expect(productionNetworks).toContain('trame-production');
  });

  it('ne nomme le staging nulle part', () => {
    expect(JSON.stringify(production)).not.toContain('staging');
  });

  it('refuse de se résoudre sans digest', async () => {
    const { TRAME_API_DIGEST: _digest, ...withoutDigest } = exampleVariables('production');

    await expect(resolvedStackConfig('production', withoutDigest)).rejects.toThrow(
      /TRAME_API_DIGEST/,
    );
  });
});
