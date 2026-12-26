import type { AdjustmentChecksV1, EngineAdjustmentCheckRequestV1 } from '@trame/shared/contracts';
import type { AdjustmentChecker } from '../lib/adjustment/adjustment-checker';

/** Accepte chaque ajustement, sauf échec demandé : les règles se testent dans le moteur. */
export class InMemoryAdjustmentChecker implements AdjustmentChecker {
  readonly requests: EngineAdjustmentCheckRequestV1[] = [];
  private failure: Error | undefined;

  failWith(failure: Error): void {
    this.failure = failure;
  }

  async check(request: EngineAdjustmentCheckRequestV1): Promise<AdjustmentChecksV1> {
    this.requests.push(request);
    if (this.failure !== undefined) {
      throw this.failure;
    }
    return {
      checks: request.adjustments.map(() => ({
        verdict: 'FEASIBLE',
        accepted: true,
        violations: [],
        coverage: [],
      })),
    };
  }
}
