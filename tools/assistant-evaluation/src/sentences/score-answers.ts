import { isAllowed } from './allowed-targets';
import type { Action, Answer, Decision, SentenceCase } from './sentence-case';

export interface AnswerError {
  caseId: string;
  expected: Decision;
  answer: Answer;
}

export interface ActionScore {
  total: number;
  rightAction: number;
}

export interface Score {
  total: number;
  /** Les abstentions n'en font pas partie. */
  answered: number;
  rightAction: number;
  rightActionAndTarget: number;
  /** Réponses hors de la liste permise : TRame les refuserait, mais la méthode les a données. */
  forbidden: number;
  /** Pour voir quelle action est mal comprise : trop peu de phrases pour un seuil par action. */
  byExpectedAction: Partial<Record<Action, ActionScore>>;
  errors: AnswerError[];
}

export function scoreAnswers(cases: SentenceCase[], answers: Map<string, Answer>): Score {
  if (cases.length === 0) throw new Error('Aucune phrase à noter.');

  const score: Score = {
    total: cases.length,
    answered: 0,
    rightAction: 0,
    rightActionAndTarget: 0,
    forbidden: 0,
    byExpectedAction: {},
    errors: [],
  };
  for (const sentenceCase of cases) {
    const answer = answers.get(sentenceCase.id);
    if (answer === undefined) throw new Error('Réponse absente : ' + sentenceCase.id);
    addAnswer(score, sentenceCase, answer);
  }
  return score;
}

function addAnswer(score: Score, sentenceCase: SentenceCase, answer: Answer): void {
  const { id: caseId, expected, situation } = sentenceCase;
  const actionScore = score.byExpectedAction[expected.action] ?? { total: 0, rightAction: 0 };
  score.byExpectedAction[expected.action] = actionScore;
  actionScore.total += 1;
  if (answer === 'abstained') {
    score.errors.push({ caseId, expected, answer });
    return;
  }

  score.answered += 1;
  if (answer === 'invalid') {
    score.forbidden += 1;
    score.errors.push({ caseId, expected, answer });
    return;
  }
  if (!isAllowed(answer, situation)) score.forbidden += 1;
  const isRightAction = answer.action === expected.action;
  const isRightTarget = answer.targetId === expected.targetId;
  if (isRightAction) {
    score.rightAction += 1;
    actionScore.rightAction += 1;
  }
  if (isRightAction && isRightTarget) score.rightActionAndTarget += 1;
  else score.errors.push({ caseId, expected, answer });
}
