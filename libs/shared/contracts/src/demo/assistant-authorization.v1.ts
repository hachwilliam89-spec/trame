import { z } from 'zod';

/**
 * Demande d'un assistant qui veut accéder à la démonstration du visiteur, telle que la page
 * d'autorisation la présente : `GET /api/v1/assistant-authorizations/:id/request`.
 */
export const assistantAuthorizationV1 = z.object({
  /** Nom donné par Trame, jamais celui que l'application déclare. */
  applicationName: z.string().min(1),
  /** Hôte vers lequel le navigateur repartira, avec ou sans accord. */
  returnHost: z.string().min(1),
  /** Vrai si la demande vient d'un programme de l'ordinateur, et non d'un site. */
  isLocalProgram: z.boolean(),
  /** Vrai si elle demande aussi à proposer des changements, que seul le visiteur applique. */
  canPropose: z.boolean(),
});

export type AssistantAuthorizationV1 = z.infer<typeof assistantAuthorizationV1>;

/** Réponse à une décision : l'adresse où le navigateur continue. */
export const assistantAuthorizationDecisionV1 = z.object({ returnUrl: z.url() });

export type AssistantAuthorizationDecisionV1 = z.infer<typeof assistantAuthorizationDecisionV1>;
