import type { ScheduleGeneration } from '@trame/api/scheduling/domain';
import type { Clock } from '@trame/platform/clock';
import { IdempotencyKey } from '@trame/platform/idempotency';
import type { DemoPreparationSteps } from './demo-planning-steps';
import { type DemoWarehouseBuilder, demoWarehouse } from './demo-warehouse';
import {
  type DemoUnitOfWork,
  fillEmptyOrganization,
  type LoadedDemoWarehouse,
} from './load-demo-warehouse';

/** L'entrepôt chargé et la génération de son planning initial, que le moteur calcule ensuite. */
export interface PreparedDemo extends LoadedDemoWarehouse {
  generationId: string;
}

/**
 * La même dans chaque organisation : elle y retrouve la préparation déjà faite. Interne, pour ne
 * jamais désigner une génération demandée par l'API.
 */
const INITIAL_PLANNING_KEY = IdempotencyKey.internal('demo-initial-planning');

/**
 * Prépare la démonstration d'une organisation vide : l'entrepôt fictif et la demande de son
 * planning initial, enregistrés tout ou rien (ADR-0038). Répétée, même après des modifications du
 * scénario, elle rend l'entrepôt et la génération d'origine.
 */
export class PrepareDemo {
  constructor(
    private readonly unitOfWork: DemoUnitOfWork<DemoPreparationSteps>,
    private readonly clock: Clock,
  ) {}

  execute(organizationId: string): Promise<PreparedDemo> {
    return this.unitOfWork.run(organizationId, (steps) =>
      prepareOrganization(steps, organizationId, this.clock),
    );
  }
}

/** La préparation seule, à appeler dans une unité de travail. */
export async function prepareOrganization(
  steps: DemoPreparationSteps,
  organizationId: string,
  clock: Clock,
  buildWarehouse: DemoWarehouseBuilder = demoWarehouse,
): Promise<PreparedDemo> {
  const existing = await steps.generations.findByKey(organizationId, INITIAL_PLANNING_KEY);
  if (existing !== undefined) {
    return preparedDemoOf(existing);
  }
  const { siteId, weekStartsOn } = await fillEmptyOrganization(
    steps,
    organizationId,
    clock,
    buildWarehouse,
  );
  const generation = await steps.startScheduleGeneration.execute({
    organizationId,
    siteId,
    weekStartsOn,
    key: INITIAL_PLANNING_KEY,
  });
  return preparedDemoOf(generation);
}

function preparedDemoOf({ id, siteId, weekStartsOn }: ScheduleGeneration): PreparedDemo {
  return { siteId, weekStartsOn, generationId: id };
}
