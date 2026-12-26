import { z } from 'zod';
import { adjustmentCheckV1, scheduleAdjustmentV1 } from './adjustment-check.v1';

/**
 * Changement proposé par un assistant et soumis au choix d'une personne (#168, ADR-0046). Il ne
 * contient aucun texte de l'assistant : seulement l'ajustement et le verdict du moteur.
 */
export const adjustmentProposalV1 = z.object({
  id: z.uuid(),
  /** Génération du planning sur lequel la proposition a été faite. */
  generationId: z.uuid(),
  adjustment: scheduleAdjustmentV1,
  /** `OUTDATED` : le planning a changé depuis, elle ne peut plus être appliquée. */
  status: z.enum(['PENDING', 'OUTDATED']),
  /** Verdict sur le planning affiché. `null` : dépassée, ou moteur indisponible. */
  check: adjustmentCheckV1.nullable(),
  createdAt: z.iso.datetime(),
});

/** Réponse de `GET /api/v1/schedule-generations/{id}/proposals`, de la plus ancienne à la plus récente. */
export const adjustmentProposalsV1 = z.object({ proposals: z.array(adjustmentProposalV1) });

/**
 * Corps de `POST /api/v1/adjustment-proposals/{id}/apply`. Même verrou que les autres écritures du
 * brouillon, qui est rendu à jour.
 */
export const applyProposalRequestV1 = z.strictObject({ expectedVersion: z.int().min(0) });

export type AdjustmentProposalV1 = z.infer<typeof adjustmentProposalV1>;
export type AdjustmentProposalsV1 = z.infer<typeof adjustmentProposalsV1>;
export type ApplyProposalRequestV1 = z.infer<typeof applyProposalRequestV1>;
