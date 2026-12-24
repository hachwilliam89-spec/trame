import type { Clock } from '@trame/platform/clock';
import type { IdGenerator } from '@trame/platform/ids';
import type { DemoUnitOfWork } from '../load-demo-warehouse';
import { prepareOrganization } from '../prepare-demo';
import {
  type DemoLimits,
  ensureRoomForGeneration,
  ensureWithinQuota,
  quotaWindowStart,
} from './demo-limits';
import type { DemoSession } from './demo-sessions';
import type { DemoUsages } from './demo-usages';
import type { DemoEntrySteps } from './enter-demo';
import { purgeDateOf, type RetiredOrganizations } from './retired-organizations';
import { sha256Hex } from './session-token';

/** Une entrée, plus les quotas consommés et l'organisation abandonnée. */
export interface DemoResetSteps extends DemoEntrySteps {
  usages: DemoUsages;
  retiredOrganizations: RetiredOrganizations;
}

export interface ResetDemoCommand {
  sessionId: string;
  /** Propre à une demande : la répéter ne recommence pas la réinitialisation. */
  resetKey: string;
}

/** La session a disparu pendant la demande : elle vient d'expirer. */
export class DemoSessionEndedError extends Error {
  constructor() {
    super('Cette démonstration est terminée.');
    this.name = 'DemoSessionEndedError';
  }
}

/**
 * Retour au scénario initial : une organisation neuve remplace celle du visiteur, qui sera purgée.
 * Tout ou rien : si la préparation échoue, le visiteur garde son scénario. Les quotas et
 * l'échéance suivent la session, donc ne repartent pas de zéro.
 */
export class ResetDemo {
  constructor(
    private readonly unitOfWork: DemoUnitOfWork<DemoResetSteps>,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
    private readonly limits: DemoLimits,
  ) {}

  execute({ sessionId, resetKey }: ResetDemoCommand): Promise<DemoSession> {
    const resetKeyHash = sha256Hex(resetKey);
    const organizationId = this.ids.next();
    return this.unitOfWork.run(organizationId, async (steps) => {
      const now = this.clock.now();
      const load = await steps.capacity.lockAndRead(now);
      const current = await steps.sessions.findById(sessionId);
      if (current === undefined) {
        throw new DemoSessionEndedError();
      }
      if (await steps.sessions.wasLastResetWith(sessionId, resetKeyHash)) {
        return current;
      }
      const resets = await steps.usages.listSince(sessionId, 'RESET', quotaWindowStart(now));
      ensureWithinQuota(resets, this.limits.resetsPerHour, now);
      ensureRoomForGeneration(load, this.limits);

      const { siteId, weekStartsOn } = await prepareOrganization(steps, organizationId, this.clock);
      const renewed = { ...current, organizationId, siteId, weekStartsOn };
      await steps.sessions.moveTo(renewed, resetKeyHash);
      await steps.usages.record(sessionId, 'RESET', now);
      await steps.retiredOrganizations.add(current.organizationId, purgeDateOf(now));
      return renewed;
    });
  }
}
