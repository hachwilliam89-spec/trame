import { AdjustmentState } from '@trame/web/scheduling/data-access';

/** Pour les tests d'un autre sujet : le brouillon n'est jamais lu, la page montre le calcul. */
export function unreadAdjustments() {
  const pending = () => new Promise<never>(() => undefined);
  const gateway = {
    draft: pending,
    checkAdjustments: pending,
    adjust: pending,
    reviseDraft: pending,
  };
  return { provide: AdjustmentState, useValue: new AdjustmentState(gateway) };
}
