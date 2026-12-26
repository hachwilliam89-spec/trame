import { describe, expect, it } from 'vitest';
import { allowedTargets } from './allowed-targets';
import { sentenceCases } from './sentence-cases';

describe('phrases du banc', () => {
  it('compte 20 phrases de réglage et 40 phrases de mesure', () => {
    const calibration = sentenceCases.filter(({ split }) => split === 'calibration');

    expect(calibration).toHaveLength(20);
    expect(sentenceCases).toHaveLength(60);
  });

  it('ne répète ni phrase ni identifiant', () => {
    expect(new Set(sentenceCases.map(({ sentence }) => sentence)).size).toBe(60);
    expect(new Set(sentenceCases.map(({ id }) => id)).size).toBe(60);
  });

  it.each(sentenceCases)('attend une réponse autorisée pour $id', ({ situation, expected }) => {
    const targets = allowedTargets(expected.action, situation);

    if (targets.length === 0) expect(expected.targetId).toBeUndefined();
    else expect(targets).toContain(expected.targetId);
  });
});
