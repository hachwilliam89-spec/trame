import { type DynamicModule, Module, type ModuleMetadata } from '@nestjs/common';
import {
  DefineSiteRuleParameters,
  GetSiteRuleParameters,
  type SiteCatalog,
  type SiteRuleParametersRepository,
} from '@trame/api/rules/application';
import { CLOCK, type Clock } from '@trame/platform/clock';
import { RuleParametersController } from './http/rule-parameters.controller';
import { SITE_CATALOG, SITE_RULE_PARAMETERS_REPOSITORY } from './injection-tokens';
import { PrismaSiteRuleParametersRepository } from './persistence/prisma-site-rule-parameters.repository';

type ImportedModule = NonNullable<ModuleMetadata['imports']>[number];

export interface RulesModuleOptions {
  /** Module de l'application qui fournit et exporte le port `SITE_CATALOG`. */
  siteCatalog: ImportedModule;
}

/**
 * Contexte `rules` : valeurs des règles réglables de chaque site (US-094, première tranche
 * d'US-040). Requiert `DatabaseModule`, `ClockModule` et `AuthModule` dans l'application.
 */
@Module({})
export class RulesModule {
  static forRoot(options: RulesModuleOptions): DynamicModule {
    return {
      module: RulesModule,
      imports: [options.siteCatalog],
      controllers: [RuleParametersController],
      providers: [
        {
          provide: SITE_RULE_PARAMETERS_REPOSITORY,
          useClass: PrismaSiteRuleParametersRepository,
        },
        {
          provide: DefineSiteRuleParameters,
          inject: [SITE_CATALOG, SITE_RULE_PARAMETERS_REPOSITORY, CLOCK],
          useFactory: (
            catalog: SiteCatalog,
            parameters: SiteRuleParametersRepository,
            clock: Clock,
          ) => new DefineSiteRuleParameters(catalog, parameters, clock),
        },
        {
          provide: GetSiteRuleParameters,
          inject: [SITE_CATALOG, SITE_RULE_PARAMETERS_REPOSITORY],
          useFactory: (catalog: SiteCatalog, parameters: SiteRuleParametersRepository) =>
            new GetSiteRuleParameters(catalog, parameters),
        },
      ],
      // Use case public : la génération y lit les valeurs à appliquer (US-094, PR 3b).
      exports: [GetSiteRuleParameters],
    };
  }
}
