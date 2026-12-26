import type {
  AdjustmentChecksV1,
  AdjustmentCheckV1,
  EngineAdjustmentCheckRequestV1,
} from '@trame/shared/contracts';
import type { AdjustmentChecker } from '../lib/adjustment/adjustment-checker';

const ACCEPTED: AdjustmentCheckV1 = {
  verdict: 'FEASIBLE',
  accepted: true,
  violations: [],
  coverage: [],
};

/** Accepte chaque ajustement, sauf réponse demandée : les règles se testent dans le moteur. */
export class InMemoryAdjustmentChecker implements AdjustmentChecker {
  readonly requests: EngineAdjustmentCheckRequestV1[] = [];
  private failure: Error | undefined;
  private answer: AdjustmentCheckV1 = ACCEPTED;

  failWith(failure: Error): void {
    this.failure = failure;
  }

  answerWith(answer: Partial<AdjustmentCheckV1>): void {
    this.answer = { ...ACCEPTED, ...answer };
  }

  async check(request: EngineAdjustmentCheckRequestV1): Promise<AdjustmentChecksV1> {
    this.requests.push(request);
    if (this.failure !== undefined) {
      throw this.failure;
    }
    return { checks: request.adjustments.map(() => this.answer) };
  }
}
