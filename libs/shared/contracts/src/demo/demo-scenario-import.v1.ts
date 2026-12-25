import { z } from 'zod';
import { requiredText } from '../common/text.v1';
import { localTimeV1 } from '../organization/shift-template.v1';

/** Limites d'un import dans la démonstration (US-096), validées par Kim le 25 décembre 2026. */
const MAX_EMPLOYEES = 40;
const MAX_POSITIONS = 10;
const MAX_SHIFT_TEMPLATES = 6;

/**
 * Bornes déduites des précédentes. Avec elles, le plus grand import reste sous la taille maximale
 * d'une requête JSON (100 Ko) : un visiteur lit toujours une erreur précise, jamais un 413.
 */
const MAX_SKILLS_PER_POSITION = 5;
const MAX_QUALIFICATIONS = MAX_EMPLOYEES * 5;
const MAX_NEED_ROWS = MAX_POSITIONS * MAX_SHIFT_TEMPLATES;
const MAX_ABSENCES = MAX_EMPLOYEES * 7;

const MINUTES_PER_WEEK = 10_080;

/**
 * Premier caractère visible interdit : `=`, `+`, `-` et `@` commencent une formule dans un tableur.
 * Le texte refusé ici ne peut pas en devenir une dans un futur export.
 */
const NOT_A_FORMULA = /^\s*[^\s=+\-@]/;

function importedText(maxLength: number) {
  return requiredText(maxLength).regex(NOT_A_FORMULA, {
    error: 'Ce texte ne peut pas commencer par =, +, - ou @.',
  });
}

/** Un repère, jamais un nom : une à trois lettres, puis un à quatre chiffres (`S01`). */
const employeeCode = z.string().regex(/^[A-Za-z]{1,3}\d{1,4}$/, {
  error: 'Un repère a une à trois lettres, puis un à quatre chiffres, comme S01. Aucun nom.',
});

const skillName = importedText(100);
const positionName = importedText(100);
const shiftTemplateLabel = importedText(50);

function atMost(limit: number, label: string): { error: string } {
  return { error: `L'import accepte au plus ${String(limit)} ${label}.` };
}

const importedPosition = z.strictObject({
  name: positionName,
  requiredSkills: z
    .array(skillName)
    .max(MAX_SKILLS_PER_POSITION, atMost(MAX_SKILLS_PER_POSITION, 'compétences par poste')),
});

const importedShiftTemplate = z.strictObject({
  label: shiftTemplateLabel,
  startTime: localTimeV1,
  /** Une fin plus tôt que le début signifie le lendemain. */
  endTime: localTimeV1,
  break: z.strictObject({
    startTime: localTimeV1,
    durationMinutes: z.int().min(1).max(1439),
  }),
});

const importedEmployee = z.strictObject({
  code: employeeCode,
  weeklyMinutesMin: z.int().min(0).max(MINUTES_PER_WEEK),
  weeklyMinutesMax: z.int().min(1).max(MINUTES_PER_WEEK),
});

const importedQualification = z.strictObject({
  employeeCode,
  skill: skillName,
  /** Dernier jour de validité, inclus. `null` : l'habilitation n'expire pas. */
  expiresOn: z.iso.date().nullable(),
});

const requiredCount = z.int().min(0).max(999);

/** Une ligne de la feuille Besoins : un créneau, un poste, et le nombre de personnes par jour. */
const importedNeed = z.strictObject({
  shiftTemplate: shiftTemplateLabel,
  position: positionName,
  requiredCounts: z.strictObject({
    monday: requiredCount,
    tuesday: requiredCount,
    wednesday: requiredCount,
    thursday: requiredCount,
    friday: requiredCount,
    saturday: requiredCount,
    sunday: requiredCount,
  }),
});

/** Une absence d'un jour entier. Sans motif : il pourrait révéler une donnée de santé. */
const importedAbsence = z.strictObject({
  employeeCode,
  weekday: z.enum(['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday']),
});

/**
 * Données lues dans le modèle Excel de Trame (US-096) : `POST /api/v1/demo/scenario-import/check`.
 * Le navigateur lit le fichier ; l'API ne reçoit que ces données, et refuse tout autre champ. Les
 * lignes se désignent entre elles par leur nom ou leur repère, comme dans le fichier.
 */
export const demoScenarioImportV1 = z.strictObject({
  /** Version du modèle Excel. */
  templateVersion: z.literal(1),
  positions: z.array(importedPosition).min(1).max(MAX_POSITIONS, atMost(MAX_POSITIONS, 'postes')),
  shiftTemplates: z
    .array(importedShiftTemplate)
    .min(1)
    .max(MAX_SHIFT_TEMPLATES, atMost(MAX_SHIFT_TEMPLATES, 'créneaux')),
  employees: z.array(importedEmployee).min(1).max(MAX_EMPLOYEES, atMost(MAX_EMPLOYEES, 'salariés')),
  qualifications: z
    .array(importedQualification)
    .max(MAX_QUALIFICATIONS, atMost(MAX_QUALIFICATIONS, 'habilitations')),
  needs: z.array(importedNeed).max(MAX_NEED_ROWS, atMost(MAX_NEED_ROWS, 'lignes de besoins')),
  absences: z.array(importedAbsence).max(MAX_ABSENCES, atMost(MAX_ABSENCES, 'absences')),
});

export type DemoScenarioImportV1 = z.infer<typeof demoScenarioImportV1>;

/** Alerte sur une donnée importée. Elle n'empêche pas l'import. */
const importWarning = z.object({
  /** JSON Pointer vers la donnée, comme dans les erreurs : `#/qualifications/3/skill`. */
  pointer: z.string(),
  detail: z.string(),
  code: z.enum(['unused_skill']),
});

/**
 * Résultat d'un contrôle réussi : le résumé à confirmer et les alertes. Des données refusées
 * donnent un 400, avec la liste `errors` commune à toutes les validations de l'API.
 */
export const demoScenarioImportCheckV1 = z.object({
  summary: z.object({
    employeeCount: z.int().min(1),
    positionCount: z.int().min(1),
    shiftTemplateCount: z.int().min(1),
    /** Places à pourvoir dans la semaine : la somme des besoins. */
    requiredPlaceCount: z.int().min(1),
  }),
  warnings: z.array(importWarning),
});

export type DemoScenarioImportCheckV1 = z.infer<typeof demoScenarioImportCheckV1>;
