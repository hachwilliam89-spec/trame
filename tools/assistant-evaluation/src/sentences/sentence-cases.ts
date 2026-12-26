import { calibrationSentences } from './calibration-sentences';
import { evaluationSentences } from './evaluation-sentences';

/** À changer dès qu'une phrase ou sa réponse attendue change : les résultats citent cette version. */
export const sentenceSetVersion = '2026-12-26.1';

export const sentenceCases = [...calibrationSentences, ...evaluationSentences];
