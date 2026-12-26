import { problemTypes } from '@trame/shared/contracts/problem-types';
import { adjustmentCheckV1, type AdjustmentCheckV1 } from '@trame/shared/contracts/scheduling';
import { PlanningHttpError } from './api-client';

/**
 * Pourquoi un ajustement n'est pas enregistré, ou pas vérifié. Le planning n'a pas changé, sauf
 * pour `unavailable` : une réponse perdue peut cacher un enregistrement, que la relecture montrera.
 */
export type AdjustmentFailure =
  /** Une règle bloque l'ajustement ; le moteur donne les faits. */
  | { kind: 'refused'; check: AdjustmentCheckV1 }
  /** Un autre onglet ou une autre personne a ajusté ce planning. */
  | { kind: 'changed' }
  /** Les données du scénario diffèrent de celles du calcul : il faut recalculer d'abord. */
  | { kind: 'scenario-changed' }
  /** Un calcul plus récent existe, ou est en cours. */
  | { kind: 'superseded' }
  | { kind: 'engine-unavailable' }
  | { kind: 'limited'; retryAt: string | undefined }
  | { kind: 'unavailable' };

const NAMED_FAILURES = new Map<unknown, AdjustmentFailure>([
  [problemTypes.scheduleDraftChanged, { kind: 'changed' }],
  [problemTypes.scenarioChanged, { kind: 'scenario-changed' }],
  [problemTypes.scheduleSuperseded, { kind: 'superseded' }],
  [problemTypes.adjustmentCheckUnavailable, { kind: 'engine-unavailable' }],
]);

export function adjustmentFailureOf(error: unknown): AdjustmentFailure {
  if (!(error instanceof PlanningHttpError)) return { kind: 'unavailable' };
  if (error.refusal?.kind === 'quota') return { kind: 'limited', retryAt: error.refusal.retryAt };
  const check = adjustmentCheckV1.safeParse(error.problem?.['check']);
  if (check.success) return { kind: 'refused', check: check.data };
  const named = NAMED_FAILURES.get(error.problem?.['type']);
  if (named !== undefined) return named;
  // Un ajustement inapplicable ou rien à annuler : l'écran montre un état dépassé.
  return { kind: error.status === 409 ? 'changed' : 'unavailable' };
}
