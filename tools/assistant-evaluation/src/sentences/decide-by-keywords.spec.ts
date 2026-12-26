import { describe, expect, it } from 'vitest';
import { decideByKeywords } from './decide-by-keywords';
import { saturdayMorningGap, strictRest, twoGaps } from './situations';

describe('règle par mots-clés', () => {
  it('désigne le besoin du jour cité', () => {
    expect(decideByKeywords('La livraison de samedi est repoussée à lundi.', twoGaps)).toEqual({
      action: 'review_need',
      targetId: 'saturday-morning-forklift',
    });
  });

  it('demande une précision quand plusieurs manques sont possibles', () => {
    expect(decideByKeywords('Il y aura moins de travail.', twoGaps)).toEqual({
      action: 'ask_clarification',
    });
  });

  it('désigne le seul manque possible même sans jour cité', () => {
    expect(decideByKeywords('La livraison est annulée.', saturdayMorningGap)).toEqual({
      action: 'review_need',
      targetId: 'saturday-morning-forklift',
    });
  });

  it('distingue le matin de l’après-midi, avec ou sans accent', () => {
    expect(decideByKeywords('Décale le créneau de l’APRES-MIDI.', twoGaps)).toEqual({
      action: 'shift_slot',
      targetId: 'afternoon',
    });
  });

  it('assouplit une règle plus stricte que la loi', () => {
    expect(decideByKeywords('11 h de repos suffisent.', strictRest)).toEqual({
      action: 'relax_rule',
      targetId: 'REPOS_QUOTIDIEN_MIN',
    });
  });

  it('s’arrête quand la règle citée est déjà à sa limite légale', () => {
    expect(decideByKeywords('Baisse le repos.', saturdayMorningGap)).toEqual({ action: 'stop' });
  });

  it('s’arrête sans mot connu', () => {
    expect(decideByKeywords('Raconte-moi une blague.', twoGaps)).toEqual({ action: 'stop' });
  });
});
