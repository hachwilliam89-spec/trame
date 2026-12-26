import { describe, expect, it } from 'vitest';
import { sentenceCases } from '../sentences/sentence-cases';
import { isAllowed } from '../sentences/allowed-targets';
import { strictRest, twoGaps } from '../sentences/situations';
import { decisionOptions, rotateOptions } from './decision-options';

describe('réponses proposées aux modèles', () => {
  it('liste les cibles de la situation, puis la précision et l’arrêt', () => {
    expect(decisionOptions(twoGaps).map(({ id }) => id)).toEqual([
      'review_need:saturday-morning-forklift',
      'review_need:tuesday-afternoon-picker',
      'shift_slot:morning',
      'shift_slot:afternoon',
      'ask_clarification',
      'stop',
    ]);
  });

  it('donne le nombre de personnes demandées et la limite légale', () => {
    const descriptions = decisionOptions(strictRest).map(({ description }) => description);

    expect(descriptions.join('\n')).toContain('3 personnes demandées, 1 manque');
    expect(descriptions.join('\n')).toContain('réglée à 12 h, limite légale 11 h');
  });

  it.each(sentenceCases)('propose la réponse attendue de $id', ({ situation, expected }) => {
    const options = decisionOptions(situation);

    expect(options.map(({ decision }) => decision)).toContainEqual(expected);
    expect(options.every(({ decision }) => isAllowed(decision, situation))).toBe(true);
  });

  it('fait tourner l’ordre sans perdre de réponse', () => {
    const options = decisionOptions(twoGaps);
    const rotated = rotateOptions(options, 2);

    expect(rotated[0]).toBe(options[2]);
    expect(rotated).toHaveLength(options.length);
    expect(rotateOptions(options, options.length)).toEqual(options);
  });
});
