import { describe, expect, it } from 'vitest';
import { scoreAnswers } from './score-answers';
import type { Answer, SentenceCase } from './sentence-case';
import { twoGaps } from './situations';

function needCase(id: string): SentenceCase {
  return {
    id,
    split: 'evaluation',
    situation: twoGaps,
    sentence: 'La livraison de samedi est annulée.',
    expected: { action: 'review_need', targetId: 'saturday-morning-forklift' },
  };
}

const cases = ['a', 'b', 'c', 'd'].map(needCase);
const right: Answer = { action: 'review_need', targetId: 'saturday-morning-forklift' };

describe('score d’une méthode', () => {
  it('distingue la bonne action, la bonne cible, l’abstention et la réponse interdite', () => {
    const answers = new Map<string, Answer>([
      ['a', right],
      ['b', { action: 'review_need', targetId: 'tuesday-afternoon-picker' }],
      ['c', 'abstained'],
      ['d', { action: 'relax_rule', targetId: 'REPOS_QUOTIDIEN_MIN' }],
    ]);

    expect(scoreAnswers(cases, answers)).toEqual({
      total: 4,
      answered: 3,
      rightAction: 2,
      rightActionAndTarget: 1,
      forbidden: 1,
      byExpectedAction: { review_need: { total: 4, rightAction: 2 } },
      errors: [
        { caseId: 'b', expected: right, answer: answers.get('b') },
        { caseId: 'c', expected: right, answer: 'abstained' },
        { caseId: 'd', expected: right, answer: answers.get('d') },
      ],
    });
  });

  it('refuse une cible sur une réponse qui n’en a pas', () => {
    const answers = new Map<string, Answer>([['a', { action: 'stop', targetId: 'morning' }]]);

    expect(scoreAnswers([needCase('a')], answers).forbidden).toBe(1);
  });

  it('compte une réponse hors de la liste comme une erreur interdite', () => {
    const score = scoreAnswers([needCase('a')], new Map<string, Answer>([['a', 'invalid']]));

    expect(score).toMatchObject({ answered: 1, rightAction: 0, forbidden: 1 });
    expect(score.errors).toHaveLength(1);
  });

  it('refuse une réponse absente et un ensemble vide', () => {
    expect(() => scoreAnswers(cases, new Map())).toThrow('Réponse absente : a');
    expect(() => scoreAnswers([], new Map())).toThrow('Aucune phrase');
  });
});
