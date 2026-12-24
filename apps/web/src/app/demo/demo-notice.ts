import { type DemoFailure, retryTimeLabel } from '@trame/web/auth/data-access';

/** Un avis sur la démonstration : ce qui se passe, puis ce que le visiteur peut faire. */
export interface DemoNotice {
  tone: 'warning' | 'error';
  title: string;
  text: string;
}

export const DEMO_ENDED: DemoNotice = {
  tone: 'warning',
  title: 'Votre démonstration est terminée',
  text: 'Elle durait 24 heures et ses données sont en cours d’effacement. Vous pouvez en ouvrir une nouvelle.',
};

/** Pourquoi « Essayer la démo » n'a pas ouvert d'entrepôt. */
export function entryNotice(failure: DemoFailure): DemoNotice {
  switch (failure.kind) {
    case 'capacity':
      return {
        tone: 'warning',
        title: 'Toutes les démonstrations sont occupées',
        text: `Rien n’a été créé. ${retryLabel(failure)}`,
      };
    case 'too-many-entries':
      return {
        tone: 'warning',
        title: 'Trop de démonstrations ouvertes depuis votre réseau',
        text: 'Réessayez plus tard, ou reprenez celle déjà ouverte dans un autre navigateur.',
      };
    default:
      return {
        tone: 'error',
        title: 'La démo n’a pas pu s’ouvrir',
        text: 'Vous pouvez réessayer : une même tentative ne crée pas deux entrepôts.',
      };
  }
}

/** Pourquoi le scénario initial n'est pas revenu. Le scénario actuel reste toujours en place. */
export function resetNotice(failure: DemoFailure): DemoNotice {
  switch (failure.kind) {
    case 'quota':
      return {
        tone: 'warning',
        title: 'Vous avez atteint la limite de retours au scénario initial par heure',
        text: `Votre scénario actuel est intact. ${retryLabel(failure)}`,
      };
    case 'capacity':
      return {
        tone: 'warning',
        title: 'Le moteur est très demandé',
        text: `Votre scénario actuel est intact. ${retryLabel(failure)}`,
      };
    default:
      return {
        tone: 'error',
        title: 'Le scénario initial n’a pas pu être préparé',
        text: 'Votre scénario actuel est intact. Vous pouvez réessayer.',
      };
  }
}

function retryLabel(failure: DemoFailure): string {
  const retryAt = 'retryAt' in failure ? failure.retryAt : undefined;
  return retryAt === undefined
    ? 'Réessayez dans quelques minutes.'
    : `Réessayez à ${retryTimeLabel(retryAt)}.`;
}
