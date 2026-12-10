import { Injectable } from '@nestjs/common';
import { GetSite, SiteNotFoundError } from '@trame/api/organization/application';
import type { SiteCatalog } from '@trame/api/rules/application';
import { resourceExists } from '../context-ports/resource-exists';

/**
 * Répond au contexte `rules` sur les sites du contexte `organization`, par son use case public.
 * L'adaptateur vit dans l'application, hors des contextes (AGENTS.md, règle 4).
 */
@Injectable()
export class SiteCatalogAdapter implements SiteCatalog {
  constructor(private readonly getSite: GetSite) {}

  async hasSite(organizationId: string, siteId: string): Promise<boolean> {
    return resourceExists(
      () => this.getSite.execute({ organizationId, siteId }),
      [SiteNotFoundError],
    );
  }
}
