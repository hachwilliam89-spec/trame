import { z } from 'zod';

/**
 * Problème de planification d'une semaine, tel que l'API l'envoie au moteur (jalon 1, issue #69).
 *
 * C'est un instantané complet : le moteur ne lit jamais la base (règle 6). Il ne contient que des
 * identifiants, jamais de nom de salarié. L'API calcule les instants des shifts dans le fuseau du
 * site (ADR-0019) ; le moteur n'interprète que les règles listées ici, avec leurs paramètres.
 */

const MINUTES_PER_DAY = 1440;
const MINUTES_PER_WEEK = 10080;

/** Identifiants des règles : termes métier affichés, donc en français. */
export const schedulingRuleIdV1 = z.enum([
  'HABILITATION_REQUISE',
  'UN_SEUL_SHIFT',
  'REPOS_QUOTIDIEN_MIN',
  'DUREE_QUOTIDIENNE_MAX',
  'DUREE_HEBDOMADAIRE_MAX',
  'VOLUME_CONTRACTUEL',
  'INDISPONIBILITE',
]);

/** Le salarié détient chaque compétence exigée, valide le jour du shift (expiration incluse). */
export const requiredQualificationRuleV1 = z.object({ id: z.literal('HABILITATION_REQUISE') });

/** Un salarié ne tient jamais deux shifts qui se chevauchent. */
export const singleShiftRuleV1 = z.object({ id: z.literal('UN_SEUL_SHIFT') });

/** Repos entre la fin d'un shift et le début du suivant (C. trav. art. L3131-1). */
export const minimumDailyRestRuleV1 = z.object({
  id: z.literal('REPOS_QUOTIDIEN_MIN'),
  minimumMinutes: z.int().min(1).max(MINUTES_PER_DAY),
});

/** Temps effectif par jour civil local (C. trav. art. L3121-18). */
export const maximumDailyDurationRuleV1 = z.object({
  id: z.literal('DUREE_QUOTIDIENNE_MAX'),
  maximumMinutes: z.int().min(1).max(MINUTES_PER_DAY),
});

/** Temps effectif sur la semaine (C. trav. art. L3121-20). */
export const maximumWeeklyDurationRuleV1 = z.object({
  id: z.literal('DUREE_HEBDOMADAIRE_MAX'),
  maximumMinutes: z.int().min(1).max(MINUTES_PER_WEEK),
});

/**
 * Temps effectif de la semaine entre le minimum restant et le maximum du contrat de chaque
 * salarié. Minimum restant = max(0, minimum − minutes d'absence valorisées), convention du modèle
 * de planification (US-033), ni règle de paie ni décompte légal.
 */
export const contractualVolumeRuleV1 = z.object({ id: z.literal('VOLUME_CONTRACTUEL') });

/** Un salarié ne tient aucun shift qui chevauche une de ses indisponibilités (US-033). */
export const unavailabilityRuleV1 = z.object({ id: z.literal('INDISPONIBILITE') });

export const schedulingRuleV1 = z.discriminatedUnion('id', [
  requiredQualificationRuleV1,
  singleShiftRuleV1,
  minimumDailyRestRuleV1,
  maximumDailyDurationRuleV1,
  maximumWeeklyDurationRuleV1,
  contractualVolumeRuleV1,
  unavailabilityRuleV1,
]);

/** Un besoin à couvrir : un créneau, un poste, un jour. */
const shiftV1 = z.object({
  /** Identifiant opaque, unique dans le problème : les affectations y renvoient. */
  id: z.string().min(1).max(100),
  /** Jour civil local du début du shift, qui porte la durée quotidienne. */
  date: z.iso.date(),
  shiftTemplateId: z.uuid(),
  positionId: z.uuid(),
  startsAt: z.iso.datetime({ offset: true }),
  endsAt: z.iso.datetime({ offset: true }),
  /** Amplitude moins la pause : le temps effectif compté par les règles de durée. */
  effectiveMinutes: z.int().min(1).max(MINUTES_PER_DAY),
  requiredSkillIds: z.array(z.uuid()).max(20),
  requiredCount: z.int().min(1).max(999),
  /**
   * Pause comprise dans le shift, en instants, telle qu'au calcul. L'instantané la garde pour
   * valoriser une absence sur ce planning, même si le créneau type change ensuite (US-033,
   * US-094). Le moteur ne la lit pas encore. Absente d'une génération plus ancienne.
   */
  breaks: z
    .array(
      z.object({
        startsAt: z.iso.datetime({ offset: true }),
        endsAt: z.iso.datetime({ offset: true }),
      }),
    )
    .max(4)
    .optional(),
});

const qualificationV1 = z.object({
  skillId: z.uuid(),
  /** Dernier jour de validité, inclus. `null` : sans expiration. */
  expiresOn: z.iso.date().nullable(),
});

/**
 * Période où le salarié est absent, début inclus, fin exclue. Sans motif : le moteur n'a pas à
 * savoir pourquoi (US-033).
 */
const unavailabilityV1 = z.object({
  startsAt: z.iso.datetime({ offset: true }),
  endsAt: z.iso.datetime({ offset: true }),
});

const employeeV1 = z.object({
  id: z.uuid(),
  qualifications: z.array(qualificationV1).max(50),
  /** Absences qui chevauchent les shifts du problème. Absent d'un message d'avant US-033 : aucune. */
  unavailabilities: z.array(unavailabilityV1).max(200).default([]),
  /** Le contrat qui couvre toute la semaine (décision du 16 novembre 2026). */
  contract: z.object({
    weeklyMinutesMin: z.int().min(0).max(MINUTES_PER_WEEK),
    weeklyMinutesMax: z.int().min(1).max(MINUTES_PER_WEEK),
    /** Minutes d'absence valorisées de la semaine (US-033), retranchées du minimum. */
    absenceMinutes: z.int().min(0).max(MINUTES_PER_WEEK).default(0),
  }),
});

/** Mode standard du cadrage §8 : la couverture est un objectif, un manque est permis et chiffré. */
export const standardObjectiveV1 = z.object({ mode: z.literal('STANDARD') });

/** Une affectation d'un planning précédent : un salarié sur un shift, désigné par son `id`. */
const referenceAssignmentV1 = z.object({
  shiftId: z.string().min(1).max(100),
  employeeId: z.uuid(),
});

/**
 * Mode stable (US-065) : la même couverture qu'en mode standard, avec le moins de changements
 * possible par rapport aux affectations de référence (pénalité de re-planification, cadrage §8).
 * Une affectation de référence dont le shift ou le salarié n'est plus dans le problème est perdue.
 */
export const stableObjectiveV1 = z.object({
  mode: z.literal('STABLE'),
  // Borne large : la taille réelle du message est limitée par `SCHEDULE_MESSAGE_MAX_BYTES`.
  referenceAssignments: z.array(referenceAssignmentV1).max(10_000),
});

export const schedulingProblemV1 = z.object({
  /** Lundi de la semaine planifiée. */
  weekStartsOn: z.iso.date(),
  /** Fuseau IANA du site (`Europe/Paris`). */
  timeZone: z.string().min(1).max(64),
  shifts: z.array(shiftV1).max(2000),
  employees: z.array(employeeV1).max(1000),
  rules: z.array(schedulingRuleV1).min(1).max(20),
  objective: z.discriminatedUnion('mode', [standardObjectiveV1, stableObjectiveV1]),
});

export type SchedulingRuleV1 = z.infer<typeof schedulingRuleV1>;
export type SchedulingProblemV1 = z.infer<typeof schedulingProblemV1>;
