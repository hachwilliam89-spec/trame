import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { RequireRoles } from '@trame/platform/auth';
import { invalidRequest } from '@trame/platform/problem-details';
import { ZodValidationPipe } from '@trame/platform/zod-validation';
import {
  type DemoScenarioImportCheckV1,
  type DemoScenarioImportV1,
  demoScenarioImportV1,
} from '@trame/shared/contracts';
import { DEMO_VISITOR_ROLE } from '../access/demo-actor-resolver';
import { findImportErrors } from './check-scenario-import';
import { summarizeImport } from './summarize-import';

/** Import d'une équipe dans la démonstration d'un visiteur (US-096). Fermé aux comptes. */
@Controller('demo/scenario-import')
export class ScenarioImportController {
  /**
   * Contrôle les données lues dans le fichier, sans rien enregistrer : ni en base, ni dans les
   * journaux. Les erreurs du contrat et celles d'ici ont le même format.
   */
  @Post('check')
  @RequireRoles(DEMO_VISITOR_ROLE)
  @HttpCode(200)
  check(
    @Body(new ZodValidationPipe(demoScenarioImportV1)) scenario: DemoScenarioImportV1,
  ): DemoScenarioImportCheckV1 {
    const errors = findImportErrors(scenario);
    if (errors.length > 0) {
      throw invalidRequest(errors);
    }
    return summarizeImport(scenario);
  }
}
