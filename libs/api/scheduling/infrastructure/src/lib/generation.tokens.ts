export const SCHEDULE_GENERATIONS = Symbol('SCHEDULE_GENERATIONS');

/** Port vers `organization`, `demand` et `staff`, fourni par un module de l'application. */
export const WEEK_PLANNING_SOURCE = Symbol('WEEK_PLANNING_SOURCE');

/** Ajustements à la main enregistrés (US-073). */
export const SCHEDULE_DRAFTS = Symbol('SCHEDULE_DRAFTS');

/** Changements proposés par un assistant (#168). */
export const ADJUSTMENT_PROPOSALS = Symbol('ADJUSTMENT_PROPOSALS');

export const SCHEDULE_GENERATION_PROGRESS = Symbol('SCHEDULE_GENERATION_PROGRESS');

/** Port vers la PE du moteur, fourni par un module de l'application (son adresse est configurée). */
export const ADJUSTMENT_CHECKER = Symbol('ADJUSTMENT_CHECKER');
