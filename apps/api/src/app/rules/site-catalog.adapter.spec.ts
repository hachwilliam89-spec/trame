import { CreateSite, GetSite } from '@trame/api/organization/application';
import { InMemorySiteRepository } from '@trame/api/organization/application/testing';
import { FixedClock } from '@trame/platform/clock';
import { SequentialIdGenerator } from '@trame/platform/ids';
import { SiteCatalogAdapter } from './site-catalog.adapter';

const ORGANIZATION_A = '0190f0a0-0000-7000-8000-00000000000a';
const ORGANIZATION_B = '0190f0a0-0000-7000-8000-00000000000b';
const UNKNOWN_ID = '0190f0a0-0000-7000-8000-0000000000ff';

describe('SiteCatalogAdapter du contexte rules', () => {
  it('reconnaît un site de l’organisation, et lui seul', async () => {
    const sites = new InMemorySiteRepository();
    const clock = new FixedClock(Temporal.Instant.from('2026-12-10T08:00:00Z'));
    const warehouse = await new CreateSite(sites, clock, new SequentialIdGenerator()).execute({
      organizationId: ORGANIZATION_A,
      code: 'DEMO',
      name: 'Entrepôt de démonstration',
      timeZone: 'Europe/Paris',
    });
    const adapter = new SiteCatalogAdapter(new GetSite(sites));

    expect(await adapter.hasSite(ORGANIZATION_A, warehouse.id)).toBe(true);
    expect(await adapter.hasSite(ORGANIZATION_A, UNKNOWN_ID)).toBe(false);
    expect(await adapter.hasSite(ORGANIZATION_B, warehouse.id)).toBe(false);
  });
});
