import { z } from 'zod';
import { schedulingRuleIdV1 } from '../scheduling/scheduling-problem.v1';
import { assistantEmployeeReferenceV1 } from './assistant-context.v1';

/*
 * Outils MCP `read_planning`, `read_coverage` et `read_constraints` (ADR-0046). Comme pour
 * `read_context`, tout est lu par un modèle de langage : aucun nom de salarié, aucun identifiant
 * interne, aucun motif d'absence. Les descriptions font partie du contrat, l'assistant les lit.
 */

const dayFilter = z.iso
  .date()
  .optional()
  .describe('Un jour de la semaine préparée, au format AAAA-MM-JJ. Absent : toute la semaine.');
const positionFilter = z
  .string()
  .min(1)
  .max(200)
  .optional()
  .describe('Nom d’un poste, tel que le donne read_context. Absent : tous les postes.');
const employeeFilter = z
  .string()
  .min(1)
  .max(20)
  .optional()
  .describe('Repère d’un salarié, comme S01. Absent : tous les salariés.');

export const readAssistantPlanningRequestV1 = z.strictObject({
  day: dayFilter,
  position: positionFilter,
  employee: employeeFilter,
});

export const readAssistantCoverageRequestV1 = z.strictObject({
  day: dayFilter,
  position: positionFilter,
  missingOnly: z
    .boolean()
    .optional()
    .describe('Vrai : seulement les créneaux où il manque du monde.'),
});

export const readAssistantConstraintsRequestV1 = z.strictObject({ employee: employeeFilter });

const siteInstant = z.iso.datetime({ offset: true });

const assistantCalculation = z.object({
  state: z.enum(['IN_PROGRESS', 'PLANNING_FOUND', 'NO_PLANNING_FOUND', 'FAILED']),
  message: z.string().describe('Ce que ce calcul a donné, en une phrase.'),
  launchedAt: siteInstant.describe('À l’heure du site.'),
  finishedAt: siteInstant.nullable().describe('À l’heure du site ; null si le calcul continue.'),
});

/** D'où vient le planning lu, et s'il est encore à jour. */
const planningOrigin = {
  calculatedAt: siteInstant.describe('Fin du calcul de ce planning, à l’heure du site.'),
  isFromLatestCalculation: z
    .boolean()
    .describe('Faux : un calcul plus récent est en cours ou n’a pas donné de planning.'),
  hasScenarioChanged: z
    .boolean()
    .describe(
      'Vrai : besoins, créneaux, salariés, absences ou règles ont changé depuis ce calcul. Ce planning n’en tient pas compte.',
    ),
  manualAdjustmentCount: z
    .int()
    .describe(
      'Modifications faites à la main par le visiteur après le calcul, déjà comprises ici.',
    ),
};

const assistantShift = {
  date: z.iso.date().describe('Jour où le créneau commence.'),
  shiftTemplate: z.string().describe('Nom du créneau type.'),
  position: z.string(),
  startsAt: siteInstant,
  endsAt: siteInstant,
};

const latestCalculation = assistantCalculation
  .nullable()
  .describe('Dernier calcul lancé, quel que soit son résultat ; null si aucun.');

/** Réponse de `read_planning`. */
export const assistantPlanningV1 = z.object({
  latestCalculation,
  planning: z
    .object({
      ...planningOrigin,
      assignments: z.array(
        z.object({
          ...assistantShift,
          effectiveMinutes: z.int().describe('Temps de travail, pause déduite.'),
          employee: assistantEmployeeReferenceV1,
        }),
      ),
      plannedHours: z
        .array(
          z.object({
            employee: assistantEmployeeReferenceV1,
            weeklyEffectiveMinutes: z.int(),
          }),
        )
        .describe('Temps de travail prévu sur toute la semaine, même si un jour est demandé.'),
    })
    .nullable()
    .describe('Le planning affiché au visiteur ; null si aucun calcul n’en a donné.'),
});

/** Réponse de `read_coverage`. */
export const assistantCoverageV1 = z.object({
  latestCalculation,
  coverage: z
    .object({
      ...planningOrigin,
      requiredPlaces: z.int(),
      filledPlaces: z.int(),
      missingPlaces: z
        .int()
        .describe('Les trois totaux suivent le jour et le poste demandés, pas missingOnly.'),
      shifts: z.array(
        z.object({
          ...assistantShift,
          requiredPlaces: z.int(),
          filledPlaces: z.int(),
          missingPlaces: z.int(),
        }),
      ),
    })
    .nullable()
    .describe('Couverture du planning affiché au visiteur ; null si aucun calcul n’en a donné.'),
});

/** Réponse de `read_constraints` : les valeurs actuelles, que le prochain calcul appliquera. */
export const assistantConstraintsV1 = z.object({
  rules: z.array(
    z.object({
      id: schedulingRuleIdV1,
      description: z.string(),
      valueMinutes: z.int().nullable().describe('Valeur réglée pour ce site ; null si sans objet.'),
      reference: z.string().nullable().describe('Article de loi ou contrat, s’il y en a un.'),
    }),
  ),
  absences: z
    .array(
      z.object({
        employee: assistantEmployeeReferenceV1,
        startsAt: siteInstant,
        endsAt: siteInstant.describe('Fin exclue.'),
      }),
    )
    .describe('Absences qui touchent la semaine, sans leur motif, que TRame ne communique pas.'),
});

export type ReadAssistantPlanningRequestV1 = z.infer<typeof readAssistantPlanningRequestV1>;
export type ReadAssistantCoverageRequestV1 = z.infer<typeof readAssistantCoverageRequestV1>;
export type ReadAssistantConstraintsRequestV1 = z.infer<typeof readAssistantConstraintsRequestV1>;
export type AssistantPlanningV1 = z.infer<typeof assistantPlanningV1>;
export type AssistantCoverageV1 = z.infer<typeof assistantCoverageV1>;
export type AssistantConstraintsV1 = z.infer<typeof assistantConstraintsV1>;
