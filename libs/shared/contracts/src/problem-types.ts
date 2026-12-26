/**
 * Types de problème propres à Trame (RFC 9457), partagés par l'API et le front.
 *
 * Ce sont des URI `tag:` (RFC 4151) : un identifiant stable et unique, fondé sur un nom de domaine
 * détenu à la date indiquée. Elles ne sont pas résolvables, ce que la RFC 9457 autorise (§3.1.1).
 * Le front compare le `type` complet d'une réponse à ces constantes (ADR-0028).
 *
 * Un type n'est jamais renommé une fois publié : on en crée un nouveau.
 * Les erreurs sans sémantique propre (404, 401, 403) gardent `about:blank`.
 */
const PROBLEM_TYPE_PREFIX = 'tag:wkhach.dev,2026-11-02:trame:problem:';

export const problemTypes = {
  /** Un autre site de l'organisation porte déjà ce code. */
  siteCodeAlreadyUsed: `${PROBLEM_TYPE_PREFIX}site-code-already-used`,
  /** La compétence est exigée par au moins un poste : elle ne peut pas être supprimée. */
  skillInUse: `${PROBLEM_TYPE_PREFIX}skill-in-use`,
  /** Le visiteur a épuisé un quota horaire de la démonstration ; `Retry-After` dit quand réessayer. */
  demoQuotaExceeded: `${PROBLEM_TYPE_PREFIX}demo-quota-exceeded`,
  /** Le visiteur a déjà un calcul en cours. */
  demoGenerationInProgress: `${PROBLEM_TYPE_PREFIX}demo-generation-in-progress`,
  /** Trop de démonstrations ouvertes ou de calculs en attente, tous visiteurs confondus. */
  demoCapacityReached: `${PROBLEM_TYPE_PREFIX}demo-capacity-reached`,
  /** Le moteur n'a pas répondu : l'ajustement n'est ni accepté ni refusé, et rien n'est modifié. */
  adjustmentCheckUnavailable: `${PROBLEM_TYPE_PREFIX}adjustment-check-unavailable`,
  /** L'ajustement enfreint une règle bloquante ; `check` porte le verdict du moteur et ses faits. */
  adjustmentRefused: `${PROBLEM_TYPE_PREFIX}adjustment-refused`,
  /** Le brouillon a changé depuis la version envoyée ; `currentVersion` porte la version à jour. */
  scheduleDraftChanged: `${PROBLEM_TYPE_PREFIX}schedule-draft-changed`,
  /** Le scénario a changé depuis le calcul : il faut le relancer avant d'ajuster. */
  scenarioChanged: `${PROBLEM_TYPE_PREFIX}scenario-changed`,
  /** Un calcul plus récent existe, ou est en cours, pour cette semaine. */
  scheduleSuperseded: `${PROBLEM_TYPE_PREFIX}schedule-superseded`,
  /** Relancer le calcul abandonnerait des ajustements : confirmer avec `abandonAdjustments`. */
  adjustmentsWouldBeLost: `${PROBLEM_TYPE_PREFIX}adjustments-would-be-lost`,
  /** Cette proposition d'un assistant est déjà décidée, ou ne correspond plus au planning. */
  proposalOutdated: `${PROBLEM_TYPE_PREFIX}proposal-outdated`,
} as const;

export type ProblemType = (typeof problemTypes)[keyof typeof problemTypes];
