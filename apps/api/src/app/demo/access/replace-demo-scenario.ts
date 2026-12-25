import type { Clock } from '@trame/platform/clock';
import type { IdGenerator } from '@trame/platform/ids';
import type { DemoWarehouseBuilder } from '../demo-warehouse';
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
export interface DemoReplacementSteps extends DemoEntrySteps {
  usages: DemoUsages;
  retiredOrganizations: RetiredOrganizations;
}

export interface ReplaceDemoScenarioCommand {
  sessionId: string;
  /** Propre à une demande : la répéter ne recommence pas le remplacement. */
  requestKey: string;
  /** Le nouvel entrepôt : le jeu fictif de départ, ou celui que le visiteur importe. */
  buildWarehouse: DemoWarehouseBuilder;
}

/** La session a disparu pendant la demande : elle vient d'expirer. */
export class DemoSessionEndedError extends Error {
  constructor() {
    super('Cette démonstration est terminée.');
    this.name = 'DemoSessionEndedError';
  }
}

/**
 * Retour au scénario initial (US-021) ou import d'une équipe (US-096) : une organisation neuve
 * remplace celle du visiteur, qui sera purgée.
 * Tout ou rien : si la préparation échoue, le visiteur garde son scénario. Les quotas et
 * l'échéance suivent la session, donc ne repartent pas de zéro. Les deux usages partagent le même
 * quota, `RESET`.
 */
export class ReplaceDemoScenario {
  constructor(
    private readonly unitOfWork: DemoUnitOfWork<DemoReplacementSteps>,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
    private readonly limits: DemoLimits,
  ) {}

  execute({
    sessionId,
    requestKey,
    buildWarehouse,
  }: ReplaceDemoScenarioCommand): Promise<DemoSession> {
    const requestKeyHash = sha256Hex(requestKey);
    const organizationId = this.ids.next();
    return this.unitOfWork.run(organizationId, async (steps) => {
      const now = this.clock.now();
      const load = await steps.capacity.lockAndRead(now);
      const current = await steps.sessions.findById(sessionId);
      if (current === undefined) {
        throw new DemoSessionEndedError();
      }
      if (await steps.sessions.wasLastResetWith(sessionId, requestKeyHash)) {
        return current;
      }
      const resets = await steps.usages.listSince(sessionId, 'RESET', quotaWindowStart(now));
      ensureWithinQuota(resets, this.limits.resetsPerHour, now);
      ensureRoomForGeneration(load, this.limits);

      const { siteId, weekStartsOn } = await prepareOrganization(
        steps,
        organizationId,
        this.clock,
        buildWarehouse,
      );
      const renewed = { ...current, organizationId, siteId, weekStartsOn };
      await steps.sessions.moveTo(renewed, requestKeyHash);
      await steps.usages.record(sessionId, 'RESET', now);
      await steps.retiredOrganizations.add(current.organizationId, purgeDateOf(now));
      return renewed;
    });
  }
}
