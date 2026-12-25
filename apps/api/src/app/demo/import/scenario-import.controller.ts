import { Body, Controller, Headers, HttpCode, Logger, Post, UseInterceptors } from '@nestjs/common';
import { type Actor, CurrentActor, RequireRoles } from '@trame/platform/auth';
import { ErrorMappingInterceptor, invalidRequest } from '@trame/platform/problem-details';
import { ZodValidationPipe } from '@trame/platform/zod-validation';
import {
  type DemoScenarioImportCheckV1,
  type DemoScenarioImportV1,
  type DemoSessionV1,
  demoScenarioImportV1,
} from '@trame/shared/contracts';
import { DEMO_VISITOR_ROLE } from '../access/demo-actor-resolver';
import { demoKeyOf } from '../access/demo-key';
import { toDemoSessionV1 } from '../access/demo-session.presenter';
import { DemoSessionEndedError, ReplaceDemoScenario } from '../access/replace-demo-scenario';
import { findImportErrors } from './check-scenario-import';
import { importedWarehouse } from './imported-warehouse';
import { summarizeImport } from './summarize-import';

/**
 * Import d'une équipe dans la démonstration d'un visiteur (US-096). Fermé aux comptes. Les données
 * importées n'entrent jamais dans les journaux.
 */
@Controller('demo/scenario-import')
@UseInterceptors(new ErrorMappingInterceptor([{ error: DemoSessionEndedError, status: 404 }]))
export class ScenarioImportController {
  private readonly logger = new Logger(ScenarioImportController.name);

  constructor(private readonly replaceScenario: ReplaceDemoScenario) {}

  /** Contrôle les données lues dans le fichier, sans rien enregistrer. */
  @Post('check')
  @RequireRoles(DEMO_VISITOR_ROLE)
  @HttpCode(200)
  check(
    @Body(new ZodValidationPipe(demoScenarioImportV1)) scenario: DemoScenarioImportV1,
  ): DemoScenarioImportCheckV1 {
    ensureImportable(scenario);
    return summarizeImport(scenario);
  }

  /**
   * Remplace le scénario du visiteur par celui du fichier, et demande son planning. Le contrôle est
   * refait : rien n'oblige un client à l'avoir demandé avant.
   */
  @Post()
  @RequireRoles(DEMO_VISITOR_ROLE)
  @HttpCode(200)
  async import(
    @CurrentActor() actor: Actor,
    @Headers('idempotency-key') key: unknown,
    @Body(new ZodValidationPipe(demoScenarioImportV1)) scenario: DemoScenarioImportV1,
  ): Promise<DemoSessionV1> {
    ensureImportable(scenario);
    const session = await this.replaceScenario.execute({
      sessionId: actor.userId,
      requestKey: demoKeyOf(key),
      buildWarehouse: importedWarehouse(scenario),
    });
    this.logger.log({ event: 'demo_scenario_imported', demoSessionId: session.id });
    return toDemoSessionV1(session);
  }
}

/** Les erreurs trouvées ici ont le même format que celles du contrat. */
function ensureImportable(scenario: DemoScenarioImportV1): void {
  const errors = findImportErrors(scenario);
  if (errors.length > 0) {
    throw invalidRequest(errors);
  }
}
