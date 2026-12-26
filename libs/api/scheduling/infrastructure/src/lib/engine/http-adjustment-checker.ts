import { Logger } from '@nestjs/common';
import {
  type AdjustmentChecker,
  AdjustmentCheckUnavailableError,
  InapplicableAdjustmentError,
} from '@trame/api/scheduling/application';
import {
  type AdjustmentChecksV1,
  adjustmentChecksV1,
  type EngineAdjustmentCheckRequestV1,
} from '@trame/shared/contracts';

export interface HttpAdjustmentCheckerOptions {
  engineUrl: string;
  timeoutMilliseconds: number;
}

const HTTP_CONFLICT = 409;

/** PE du moteur, appelée en HTTP synchrone sur le réseau interne (ADR-0005). */
export class HttpAdjustmentChecker implements AdjustmentChecker {
  private readonly logger = new Logger(HttpAdjustmentChecker.name);
  private readonly url: URL;

  constructor(private readonly options: HttpAdjustmentCheckerOptions) {
    this.url = new URL('/adjustment-checks', options.engineUrl);
  }

  async check(request: EngineAdjustmentCheckRequestV1): Promise<AdjustmentChecksV1> {
    try {
      return await this.askEngine(request);
    } catch (error) {
      if (error instanceof InapplicableAdjustmentError) {
        throw error;
      }
      this.logger.warn({ event: 'adjustment_check_unavailable', reason: reasonOf(error) });
      throw new AdjustmentCheckUnavailableError({ cause: error });
    }
  }

  private async askEngine(request: EngineAdjustmentCheckRequestV1): Promise<AdjustmentChecksV1> {
    const response = await fetch(this.url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(request),
      signal: AbortSignal.timeout(this.options.timeoutMilliseconds),
    });
    if (response.status === HTTP_CONFLICT) {
      throw new InapplicableAdjustmentError();
    }
    if (!response.ok) {
      throw new Error(`Réponse ${response.status} du moteur.`);
    }
    const parsed = adjustmentChecksV1.safeParse(await response.json());
    if (!parsed.success) {
      throw new Error('Réponse du moteur hors contrat.');
    }
    // Les verdicts se lisent par position : un compte différent les attribuerait à tort.
    if (parsed.data.checks.length !== request.adjustments.length) {
      throw new Error('Le moteur n’a pas rendu un verdict par ajustement.');
    }
    return parsed.data;
  }
}

function reasonOf(error: unknown): string {
  return error instanceof Error ? `${error.name}: ${error.message}` : 'inconnue';
}
