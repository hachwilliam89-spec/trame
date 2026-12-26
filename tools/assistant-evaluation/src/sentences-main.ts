import { decideByKeywords } from './sentences/decide-by-keywords';
import { replaceKnownNames } from './sentences/replace-known-names';
import { scoreAnswers, type Score } from './sentences/score-answers';
import { sentenceCases, sentenceSetVersion } from './sentences/sentence-cases';
import type { Split } from './lib/scenario';

function scoreKeywords(split: Split): Score {
  const cases = sentenceCases.filter((sentenceCase) => sentenceCase.split === split);
  const answers = new Map(
    cases.map(({ id, sentence, situation }) => {
      const sentSentence = replaceKnownNames(sentence, situation.employees);
      return [id, decideByKeywords(sentSentence, situation)];
    }),
  );
  return scoreAnswers(cases, answers);
}

const report = {
  sentenceSetVersion,
  method: 'keywords',
  calibration: scoreKeywords('calibration'),
  evaluation: scoreKeywords('evaluation'),
};
console.log(JSON.stringify(report, null, 2));
