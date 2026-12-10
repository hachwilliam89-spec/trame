import { Module } from '@nestjs/common';
import { OrganizationModule } from '@trame/api/organization/infrastructure';
import { SITE_CATALOG } from '@trame/api/rules/infrastructure';
import { SiteCatalogAdapter } from './site-catalog.adapter';

/** Fournit au contexte `rules` son port vers le contexte `organization`. */
@Module({
  imports: [OrganizationModule],
  providers: [{ provide: SITE_CATALOG, useClass: SiteCatalogAdapter }],
  exports: [SITE_CATALOG],
})
export class RulesSiteCatalogModule {}
