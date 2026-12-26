import { z } from 'zod';

const localTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

const assistantPosition = z.object({
  name: z.string(),
  requiredSkills: z.array(z.string()),
});

const assistantShiftTemplate = z.object({
  label: z.string(),
  startTime: localTime.describe('Heure locale du site.'),
  endTime: localTime.describe('Heure locale du site ; avant le début, elle tombe le lendemain.'),
  break: z.object({ startTime: localTime, durationMinutes: z.int() }),
});

/** Désigne un salarié auprès d'un assistant, dans toutes ses lectures. */
export const assistantEmployeeReferenceV1 = z
  .string()
  .regex(/^S\d{2,}$/)
  .describe('Repère donné par TRame à la place du nom.');

const assistantEmployee = z.object({
  reference: assistantEmployeeReferenceV1,
  qualifications: z.array(
    z.object({
      skill: z.string(),
      expiresOn: z.iso
        .date()
        .nullable()
        .describe('Dernier jour de validité, inclus ; null si elle n’expire pas.'),
    }),
  ),
  contract: z
    .object({ weeklyMinutesMin: z.int(), weeklyMinutesMax: z.int() })
    .nullable()
    .describe('Volume hebdomadaire en minutes ; null si aucun contrat ne couvre la semaine.'),
});

/**
 * Réponse de l'outil MCP `read_context`. Tout y est lu par un modèle de langage : aucun nom de
 * salarié, aucun identifiant interne, aucun motif d'absence n'y figure. Les descriptions font
 * partie du contrat, l'assistant les lit.
 */
export const assistantContextV1 = z.object({
  site: z.object({ name: z.string(), timeZone: z.string() }),
  week: z.object({ startsOn: z.iso.date(), endsOn: z.iso.date() }),
  demoExpiresAt: z.iso.datetime(),
  positions: z.array(assistantPosition),
  shiftTemplates: z.array(assistantShiftTemplate),
  employees: z.array(assistantEmployee),
});

export type AssistantContextV1 = z.infer<typeof assistantContextV1>;
