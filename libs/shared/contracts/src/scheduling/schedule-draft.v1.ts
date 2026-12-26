import { z } from 'zod';
import { adjustmentViolationV1, scheduleAdjustmentV1 } from './adjustment-check.v1';
import { scheduleV1 } from './schedule-reported.v1';

/**
 * Brouillon d'un planning ajusté à la main (US-073), rendu par
 * `GET /api/v1/schedule-generations/{id}/draft` et par chaque écriture. Une génération réussie a
 * toujours son brouillon : à la version 0, il est identique au planning calculé.
 */
export const scheduleDraftV1 = z.object({
  /** Génération dont part le brouillon ; elle n'est jamais modifiée. */
  generationId: z.uuid(),
  /** À renvoyer dans `expectedVersion` avec la prochaine écriture. 0 : jamais ajusté. */
  version: z.int().min(0),
  /** Le planning calculé, une fois les ajustements appliqués. */
  schedule: scheduleV1,
  /** Ajustements appliqués, du plus ancien au plus récent ; ceux qui sont annulés n'y sont plus. */
  adjustments: z.array(scheduleAdjustmentV1),
  /** Écarts tolérés dans un brouillon : les heures à compléter. Vide : toutes les règles passent. */
  violations: z.array(adjustmentViolationV1),
  /** Au moins un ajustement est appliqué : le planning est « ajusté à la main ». */
  canUndo: z.boolean(),
  canRedo: z.boolean(),
  /** Dernière écriture. `null` : jamais ajusté. */
  updatedAt: z.iso.datetime().nullable(),
});

const expectedVersionV1 = z.int().min(0);

/**
 * Corps de `POST …/draft/adjustments`. Si le brouillon n'est plus à `expectedVersion`, l'écriture
 * est refusée (409) avec `currentVersion`, sans rien modifier.
 */
export const adjustScheduleRequestV1 = z.strictObject({
  expectedVersion: expectedVersionV1,
  adjustment: scheduleAdjustmentV1,
});

/** Corps de `POST …/draft/undo`, `…/draft/redo` et `…/draft/abandon`. */
export const reviseScheduleDraftRequestV1 = z.strictObject({ expectedVersion: expectedVersionV1 });

export type ScheduleDraftV1 = z.infer<typeof scheduleDraftV1>;
export type AdjustScheduleRequestV1 = z.infer<typeof adjustScheduleRequestV1>;
export type ReviseScheduleDraftRequestV1 = z.infer<typeof reviseScheduleDraftRequestV1>;
