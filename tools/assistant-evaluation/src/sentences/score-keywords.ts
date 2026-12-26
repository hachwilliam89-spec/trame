import { decideByKeywords } from './decide-by-keywords';
import { replaceKnownNames } from './replace-known-names';
import { scoreAnswers, type Score } from './score-answers';
import type { SentenceCase } from './sentence-case';

/** La note de la règle par mots-clés, qui lit les mêmes phrases que les modèles. */
export function scoreKeywords(cases: SentenceCase[]): Score {
  const answers = new Map(
    cases.map(({ id, sentence, situation }) => {
      const sentSentence = replaceKnownNames(sentence, situation.employees);
      return [id, decideByKeywords(sentSentence, situation)];
    }),
  );
  return scoreAnswers(cases, answers);
}
