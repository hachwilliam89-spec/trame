import type { AdjustmentSummary } from '../adjustment/adjustment-summary';
import type { AttemptMessage } from '../planning-status';

/** Ce qui décide du bouton de calcul et de ce qui l'accompagne. */
export interface RunFacts {
  /** Ce que l'écran dit du dernier calcul. */
  message: AttemptMessage;
  hasSchedule: boolean;
  isCalculating: boolean;
  isSaving: boolean;
  /** Vrai tant que le quota de calculs de la démonstration est épuisé (US-021). */
  isOverQuota: boolean;
  /** Vrai si relancer abandonnerait des ajustements à la main : le manager doit confirmer. */
  needsConfirmation: boolean;
  /** Vrai si la semaine a au moins un besoin enregistré. */
  hasNeeds: boolean;
  modificationCount: number;
}

/** Le bouton de calcul du panneau. */
export interface ScenarioRun {
  label: string;
  canRun: boolean;
  /** Pourquoi le bouton est indisponible, ou ce qu'il va faire. */
  note: string;
  /** L'issue d'un calcul sans planning ; vide sinon. */
  outcome: string;
  /** Le bouton qui renonce au calcul pour garder les ajustements ; absent sinon. */
  cancelLabel?: string;
}

const NO_NEEDS =
  'Aucun besoin à couvrir cette semaine : ajoutez-en au moins un pour relancer le moteur.';

export function scenarioRun(facts: RunFacts): ScenarioRun {
  if (facts.isCalculating) return ongoingRun(facts.message);
  const blocker = runBlocker(facts);
  if (facts.needsConfirmation) return confirmation(facts.message, blocker);
  return {
    label: facts.hasSchedule ? 'Optimiser' : 'Générer le planning',
    canRun: blocker === undefined,
    note: blocker ?? readyNote(facts.hasSchedule),
    outcome: outcomeLabel(facts),
  };
}

export function modificationCountLabel(count: number, calculatedAt: string | undefined): string {
  if (calculatedAt === undefined) return 'Aucun planning calculé pour cette semaine';
  const since = `depuis le calcul de ${calculatedAt}`;
  if (count === 0) return `Aucune modification ${since}`;
  return count === 1 ? `1 modification ${since}` : `${count} modifications ${since}`;
}

/** Un calcul en cours ou sans planning a sa propre phrase ; sinon, le planning peut dater ou être ajusté. */
export function pageMessage(
  facts: RunFacts,
  calculatedAt: string | undefined,
  adjustment: AdjustmentSummary | undefined,
): AttemptMessage {
  if (facts.isCalculating || facts.message.tone !== 'neutral') return facts.message;
  if (calculatedAt !== undefined && facts.modificationCount > 0) {
    return staleMessage(facts, calculatedAt);
  }
  if (adjustment === undefined) return facts.message;
  return {
    tone: adjustment.isIncomplete ? 'warning' : 'neutral',
    text: adjustment.message,
    action: undefined,
    actionLabel: undefined,
  };
}

/** Le planning affiché ne tient pas encore compte des modifications enregistrées. */
export function staleMessage(facts: RunFacts, calculatedAt: string): AttemptMessage {
  const count = facts.modificationCount;
  const modifications = count === 1 ? 'votre modification' : `vos ${count} modifications`;
  const text = `À recalculer. Ce planning date de ${calculatedAt}, avant ${modifications}.`;
  if (!facts.hasNeeds) {
    return {
      tone: 'verdict',
      text: `${text} ${NO_NEEDS}`,
      action: undefined,
      actionLabel: undefined,
    };
  }
  return { tone: 'verdict', text, action: 'generate', actionLabel: 'Optimiser' };
}

/** Une réponse perdue ou un suivi coupé se reprend depuis le panneau, qui couvre l'écran étroit. */
function ongoingRun(message: AttemptMessage): ScenarioRun {
  if (message.actionLabel !== undefined) {
    return { label: message.actionLabel, canRun: true, note: message.text, outcome: '' };
  }
  return {
    label: 'Calcul en cours…',
    canRun: false,
    note: 'Les réglages reprennent dès la fin du calcul.',
    outcome: '',
  };
}

/** Un calcul relancé repart du scénario : les ajustements à la main seraient perdus (US-073). */
function confirmation(message: AttemptMessage, blocker: string | undefined): ScenarioRun {
  return {
    label: message.actionLabel ?? '',
    canRun: blocker === undefined,
    note: blocker ?? message.text,
    outcome: '',
    cancelLabel: 'Garder mes ajustements',
  };
}

function runBlocker(facts: RunFacts): string | undefined {
  if (facts.isSaving) return 'Enregistrement en cours…';
  if (facts.isOverQuota) return 'Le bouton reviendra dès que la limite sera levée.';
  if (!facts.hasNeeds) return NO_NEEDS;
  if (facts.hasSchedule && facts.modificationCount === 0) {
    return 'Modifiez une donnée pour relancer le moteur.';
  }
  return undefined;
}

function readyNote(hasSchedule: boolean): string {
  return hasSchedule
    ? 'Le moteur recalcule en changeant le moins d’affectations possible.'
    : 'Le moteur calcule un premier planning pour cette semaine.';
}

function outcomeLabel(facts: RunFacts): string {
  if (facts.message.tone === 'neutral') return '';
  const kept = facts.modificationCount > 0 ? ' Vos modifications sont conservées.' : '';
  return facts.message.text + kept;
}
