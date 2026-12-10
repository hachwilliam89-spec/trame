import type { SiteCatalog } from '../lib/ports/site-catalog';

/** Catalogue en mémoire, pour les tests : les sites y sont déclarés à la main. */
export class InMemorySiteCatalog implements SiteCatalog {
  private readonly sites = new Set<string>();

  addSite(organizationId: string, siteId: string): void {
    this.sites.add(keyOf(organizationId, siteId));
  }

  async hasSite(organizationId: string, siteId: string): Promise<boolean> {
    return this.sites.has(keyOf(organizationId, siteId));
  }
}

function keyOf(organizationId: string, siteId: string): string {
  return `${organizationId}/${siteId}`.toLowerCase();
}
