import { type DemoFailure, retryLabel } from '@trame/web/auth/data-access';
import type { FileRefusal } from '@trame/web/demo/data-access';

/** Un avis : ce qui se passe, puis ce que le visiteur peut faire. */
export interface ImportNotice {
  tone: 'warning' | 'error';
  title: string;
  text: string;
}

export function refusalNotice(refusal: FileRefusal, fileName: string): ImportNotice {
  return {
    tone: 'error',
    title: 'Ce fichier n’est pas accepté',
    text: `«\u00a0${fileName}\u00a0» ${explainRefusal(refusal)}`,
  };
}

/** Le contrôle n'a pas abouti : le fichier n'est pas en cause. */
export function checkFailureNotice(failure: DemoFailure): ImportNotice {
  if (failure.kind === 'unavailable') {
    return {
      tone: 'error',
      title: 'Votre fichier n’a pas pu être contrôlé',
      text: 'Votre scénario actuel est intact. Vous pouvez choisir à nouveau le fichier.',
    };
  }
  return {
    tone: 'warning',
    title: 'Vous avez fait beaucoup de demandes en une heure',
    text: `Votre scénario actuel est intact. ${retryLabel(failure)}`,
  };
}

export function importFailureNotice(failure: DemoFailure): ImportNotice {
  switch (failure.kind) {
    case 'quota':
      return {
        tone: 'warning',
        title: 'Vous avez atteint la limite d’imports et de retours au scénario initial par heure',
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
        title: 'Votre équipe n’a pas pu être importée',
        text: 'Votre scénario actuel est intact. Vous pouvez réessayer.',
      };
  }
}

function explainRefusal(refusal: FileRefusal): string {
  switch (refusal.reason) {
    case 'wrong-format':
      return 'n’est pas au bon format. Seul le modèle Excel .xlsx est accepté\u00a0: téléchargez-le, puis recopiez-y vos données.';
    case 'too-large':
      return 'dépasse la taille autorisée, 1 Mo. Repartez du modèle, sans image ni feuille ajoutée.';
    case 'unreadable':
      return 'n’a pas pu être lu. Ouvrez-le dans Excel, enregistrez-le au format .xlsx, puis réessayez.';
    case 'missing-sheet':
      return `est incomplet. La feuille ${refusal.sheet} est absente\u00a0: reprenez-la dans le modèle.`;
    case 'missing-column':
      return `est incomplet. La colonne ${refusal.column} est absente de la feuille ${refusal.sheet} : reprenez-la dans le modèle.`;
    case 'unknown-version':
      return 'ne correspond pas au modèle de Trame. Téléchargez le modèle actuel, puis recopiez-y vos données.';
  }
}
