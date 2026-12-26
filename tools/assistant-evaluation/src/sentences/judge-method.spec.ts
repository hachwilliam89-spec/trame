import { describe, expect, it } from 'vitest';
import { judgeMethod } from './judge-method';
import type { Score } from './score-answers';

function score(change: Partial<Score>): Score {
  return {
    total: 40,
    answered: 40,
    rightAction: 36,
    rightActionAndTarget: 36,
    forbidden: 0,
    byExpectedAction: {},
    errors: [],
    ...change,
  };
}

const keywords = score({ rightAction: 30 });

describe('seuils validés le 26 décembre 2026', () => {
  it('retient une méthode juste au niveau des seuils', () => {
    expect(judgeMethod(score({}), keywords)).toEqual({ isAccepted: true, reasons: [] });
  });

  it('refuse sous 9 bonnes actions sur 10 réponses', () => {
    const verdict = judgeMethod(score({ rightAction: 35 }), score({ rightAction: 20 }));

    expect(verdict.reasons).toEqual(['Moins de 9 bonnes actions sur 10 réponses.']);
  });

  it('refuse moins de 15 points d’avance sur les mots-clés', () => {
    const verdict = judgeMethod(score({}), score({ rightAction: 31 }));

    expect(verdict.reasons).toEqual(['Moins de 15 points d’avance sur les mots-clés.']);
  });

  it('compte une abstention comme une phrase non comprise dans l’avance', () => {
    const cautious = score({ answered: 10, rightAction: 10 });

    expect(judgeMethod(cautious, keywords).reasons).toEqual([
      'Moins de 15 points d’avance sur les mots-clés.',
    ]);
  });

  it('refuse une méthode qui ne répond jamais', () => {
    const silent = score({ answered: 0, rightAction: 0 });

    expect(judgeMethod(silent, keywords).isAccepted).toBe(false);
  });

  it('refuse deux méthodes mesurées sur un nombre de phrases différent', () => {
    expect(() => judgeMethod(score({}), score({ total: 20 }))).toThrow('mêmes phrases');
  });
});
