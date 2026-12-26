import type { ScheduleAdjustmentV1, ScheduleDraftV1 } from '@trame/shared/contracts/scheduling';
import { retryTimeLabel } from '@trame/web/auth/data-access';
import type { AdjustmentFailure } from '@trame/web/scheduling/data-access';
import type { PlanningFacts } from '../planning-facts';
import {
  adjustmentLabel,
  blockingViolations,
  hoursToCompleteText,
  refusalReason,
} from './adjustment-text';

/**
 * Ce qui remet l'écran d'aplomb : relire le brouillon, rouvrir la semaine entière quand un nouveau
 * calcul a remplacé le planning, ou ouvrir le scénario pour recalculer.
 */
export type AdjustmentRemedy = 'reload-draft' | 'reload-week' | 'open-scenario';

export interface AdjustmentNotice {
  tone: 'done' | 'error';
  title: string;
  text: string;
  remedy?: { action: AdjustmentRemedy; label: string };
}

/** Un ajustement enregistré, avec les heures que les personnes touchées doivent compléter. */
export function savedNotice(
  title: string,
  adjustment: ScheduleAdjustmentV1 | undefined,
  draft: ScheduleDraftV1,
  facts: PlanningFacts,
): AdjustmentNotice {
  if (adjustment === undefined) return { tone: 'done', title, text: '' };
  const changes = [...adjustment.removed, ...adjustment.added];
  const people = new Set(changes.map((assignment) => assignment.employeeId));
  const toComplete = draft.violations.filter((violation) => people.has(violation.employeeId));
  const sentences = [`${adjustmentLabel(adjustment, facts)}.`];
  if (toComplete.length > 0) {
    const hours = toComplete.map((violation) => hoursToCompleteText(violation, facts));
    sentences.push(`À compléter : ${hours.join(' ; ')}.`);
  }
  return { tone: 'done', title, text: sentences.join(' ') };
}

export function failureNotice(failure: AdjustmentFailure, facts: PlanningFacts): AdjustmentNotice {
  switch (failure.kind) {
    case 'refused': {
      const [first] = blockingViolations(failure.check);
      const person = first === undefined ? '' : `${facts.nameOf(first.employeeId)} : `;
      const text = `${person}${refusalReason(failure.check, facts)}. Le planning n’a pas changé.`;
      return { tone: 'error', title: 'Ajustement refusé', text };
    }
    case 'changed':
      return {
        tone: 'error',
        title: 'Le planning a changé entre-temps',
        text: 'Une autre personne ou un autre onglet l’a modifié. Votre dernier ajustement n’est pas enregistré.',
        remedy: { action: 'reload-draft', label: 'Afficher la version à jour' },
      };
    case 'superseded':
      return {
        tone: 'error',
        title: 'Un nouveau calcul remplace ce planning',
        text: 'Votre dernier ajustement n’est pas enregistré.',
        remedy: { action: 'reload-week', label: 'Afficher la version à jour' },
      };
    case 'scenario-changed':
      return {
        tone: 'error',
        title: 'Le scénario a changé depuis ce calcul',
        text: 'Relancez d’abord le calcul : un ajustement serait vérifié avec des données dépassées.',
        remedy: { action: 'open-scenario', label: 'Modifier le scénario' },
      };
    case 'engine-unavailable':
      return {
        tone: 'error',
        title: 'Vérification indisponible',
        text: 'Le moteur ne répond pas. Rien n’est enregistré : le planning reste celui affiché.',
        remedy: { action: 'reload-draft', label: 'Réessayer' },
      };
    case 'limited':
      return {
        tone: 'error',
        title: 'Limite de la démonstration atteinte',
        text: `Rien n’est enregistré. ${retrySentence(failure.retryAt)}`,
        remedy: { action: 'reload-draft', label: 'Réessayer' },
      };
    case 'unavailable':
      return {
        tone: 'error',
        title: 'Réponse perdue',
        text: 'Relisez le planning pour savoir si votre dernier ajustement est enregistré.',
        remedy: { action: 'reload-draft', label: 'Relire le planning' },
      };
  }
}

function retrySentence(retryAt: string | undefined): string {
  return retryAt === undefined ? 'Réessayez plus tard.' : `Réessayez à ${retryTimeLabel(retryAt)}.`;
}
