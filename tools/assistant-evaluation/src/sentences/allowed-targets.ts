import type { Action, Decision, Situation } from './sentence-case';

/** Ce que chaque action peut désigner dans cette situation ; vide pour une action sans cible. */
export function allowedTargets(action: Action, situation: Situation): string[] {
  switch (action) {
    case 'review_need':
      return situation.gaps.map(({ id }) => id);
    case 'shift_slot':
      return situation.slots.map(({ id }) => id);
    case 'relax_rule':
      return situation.tightenedRules.map(({ id }) => id);
    case 'ask_clarification':
    case 'stop':
      return [];
  }
}

/** TRame refuse une réponse hors de la liste, quelle que soit la méthode qui l'a donnée. */
export function isAllowed(decision: Decision, situation: Situation): boolean {
  const { action, targetId } = decision;
  if (action === 'ask_clarification' || action === 'stop') return targetId === undefined;
  return targetId !== undefined && allowedTargets(action, situation).includes(targetId);
}
