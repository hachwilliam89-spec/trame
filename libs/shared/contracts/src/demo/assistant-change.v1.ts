import { z } from 'zod';
import { schedulingRuleIdV1 } from '../scheduling/scheduling-problem.v1';
import { assistantEmployeeReferenceV1 } from './assistant-context.v1';
import { planningOrigin, touchedShift } from './assistant-planning-fields';

/*
 * Outil MCP `check_change` (ADR-0046) : un changement du planning, jugé par le moteur sans être
 * enregistré. Comme pour les lectures, aucun nom de salarié et aucun identifiant interne.
 */

/** Un échange retire deux affectations et en ajoute deux : rien de plus grand n'est accepté. */
const MAX_ASSIGNMENTS = 2;

/** Un salarié sur un créneau, désignés par les noms que donne `read_planning`. */
const assistantAssignmentV1 = z.strictObject({
  employee: z.string().min(1).max(20).describe('Repère du salarié, comme S01.'),
  date: z.iso.date().describe('Jour où le créneau commence, au format AAAA-MM-JJ.'),
  shiftTemplate: z.string().min(1).max(200).describe('Nom du créneau type.'),
  position: z.string().min(1).max(200).describe('Nom du poste.'),
});

export const checkAssistantChangeRequestV1 = z.strictObject({
  removed: z
    .array(assistantAssignmentV1)
    .max(MAX_ASSIGNMENTS)
    .describe('Affectations à retirer du planning affiché. Vide pour une simple affectation.'),
  added: z
    .array(assistantAssignmentV1)
    .max(MAX_ASSIGNMENTS)
    .describe('Affectations à ajouter. Vide pour un simple retrait.'),
});

/** Réponse de `check_change`. */
export const assistantChangeCheckV1 = z.object({
  ...planningOrigin,
  isAllowed: z
    .boolean()
    .describe('Verdict du moteur. Vrai même s’il reste des heures à compléter, alors signalées.'),
  findings: z
    .array(
      z.object({
        ruleId: schedulingRuleIdV1,
        isBlocking: z
          .boolean()
          .describe('Vrai : cette règle refuse le changement. Faux : à signaler au visiteur.'),
        employee: assistantEmployeeReferenceV1,
        explanation: z.string().describe('Ce que le moteur a constaté.'),
        measuredMinutes: z.int().nullable().describe('Durée constatée ; null si sans objet.'),
        limitMinutes: z.int().nullable().describe('Limite de la règle ; null si sans objet.'),
        shifts: z.array(z.object(touchedShift)).describe('Créneaux en cause.'),
      }),
    )
    .describe('Règles enfreintes après le changement ; vide si toutes passent.'),
  plannedHours: z
    .array(
      z.object({
        employee: assistantEmployeeReferenceV1,
        weeklyEffectiveMinutesBefore: z.int(),
        weeklyEffectiveMinutesAfter: z.int(),
      }),
    )
    .describe('Temps de travail de la semaine des salariés concernés, avant et après.'),
  coverage: z
    .array(
      z.object({
        ...touchedShift,
        requiredPlaces: z.int(),
        filledPlaces: z.int(),
        missingPlaces: z.int(),
      }),
    )
    .describe('Places des créneaux touchés, une fois le changement fait.'),
});

/** Réponse de `propose_change` : le verdict, et si la proposition attend le choix du visiteur. */
export const assistantChangeProposalV1 = assistantChangeCheckV1.extend({
  isProposed: z
    .boolean()
    .describe(
      'Vrai : la proposition est affichée dans TRame. Le planning ne change que si le visiteur l’applique. Faux : une règle refuse le changement, rien n’est affiché.',
    ),
});

export type CheckAssistantChangeRequestV1 = z.infer<typeof checkAssistantChangeRequestV1>;
export type AssistantChangeCheckV1 = z.infer<typeof assistantChangeCheckV1>;
export type AssistantChangeProposalV1 = z.infer<typeof assistantChangeProposalV1>;
