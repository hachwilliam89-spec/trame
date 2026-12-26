import type { AdjustmentChecksV1, EngineAdjustmentCheckRequestV1 } from '@trame/shared/contracts';

/**
 * Port vers la PE du moteur (ADR-0005) : lui seul juge un planning.
 * Lève `InapplicableAdjustmentError` ou `AdjustmentCheckUnavailableError`.
 */
export interface AdjustmentChecker {
  check(request: EngineAdjustmentCheckRequestV1): Promise<AdjustmentChecksV1>;
}
