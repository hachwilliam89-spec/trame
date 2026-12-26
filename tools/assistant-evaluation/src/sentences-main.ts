import { calibrationSentences } from './sentences/calibration-sentences';
import { evaluationSentences } from './sentences/evaluation-sentences';
import { scoreKeywords } from './sentences/score-keywords';
import { sentenceSetVersion } from './sentences/sentence-cases';

const report = {
  sentenceSetVersion,
  method: 'keywords',
  calibration: scoreKeywords(calibrationSentences),
  evaluation: scoreKeywords(evaluationSentences),
};
console.log(JSON.stringify(report, null, 2));
