import type { Score } from './score-answers';

/** Seuils validés par Kim le 26 décembre 2026 (issue #24), avant tout appel à un modèle. */
const MINIMUM_RIGHT_PERCENT = 90;
const MINIMUM_LEAD_POINTS = 15;

export interface Verdict {
  isAccepted: boolean;
  reasons: string[];
}

/** Les comparaisons restent en nombres entiers : 36 sur 40 vaut exactement 90 %. */
export function judgeMethod(method: Score, keywords: Score): Verdict {
  if (method.total !== keywords.total) {
    throw new Error('Les deux méthodes doivent répondre aux mêmes phrases.');
  }

  const reasons: string[] = [];
  const isRightOftenEnough =
    method.answered > 0 && method.rightAction * 100 >= method.answered * MINIMUM_RIGHT_PERCENT;
  if (!isRightOftenEnough) reasons.push('Moins de 9 bonnes actions sur 10 réponses.');

  const leadInSentences = method.rightAction - keywords.rightAction;
  if (leadInSentences * 100 < method.total * MINIMUM_LEAD_POINTS) {
    reasons.push('Moins de 15 points d’avance sur les mots-clés.');
  }
  return { isAccepted: reasons.length === 0, reasons };
}
