import { qualificationLabels } from './qualification-view';

const CACES_3 = 'caces-3';
const MONDAY = '2026-11-23';
const nameOf = (skillId: string) =>
  skillId === CACES_3 ? 'CACES R489 catégorie 3' : 'Habilitation inconnue';

function labelFor(expiresOn: string | null): string | undefined {
  const [qualification] = qualificationLabels([{ skillId: CACES_3, expiresOn }], nameOf, MONDAY);
  return qualification?.label;
}

describe('habilitations relues dans la semaine affichée', () => {
  it('BDD : annonce une échéance pendant la semaine, dernier jour inclus', () => {
    expect(labelFor('2026-11-25')).toBe('CACES R489 catégorie 3 jusqu’au mer. 25 inclus');
    expect(labelFor('2026-11-23')).toBe('CACES R489 catégorie 3 jusqu’au lun. 23 inclus');
    expect(labelFor('2026-11-29')).toBe('CACES R489 catégorie 3 jusqu’au dim. 29 inclus');
  });

  it('BDD : indique une habilitation échue avant le lundi', () => {
    expect(labelFor('2026-11-22')).toBe('CACES R489 catégorie 3 expirée');
  });

  it('BDD : laisse le nom seul pour une échéance après le dimanche ou sans échéance', () => {
    expect(labelFor('2026-11-30')).toBe('CACES R489 catégorie 3');
    expect(labelFor(null)).toBe('CACES R489 catégorie 3');
  });

  it('dit l’état de chaque habilitation, pour la mettre en évidence', () => {
    const states = ['2026-11-22', '2026-11-25', null].map(
      (expiresOn) =>
        qualificationLabels([{ skillId: CACES_3, expiresOn }], nameOf, MONDAY)[0]?.state,
    );

    expect(states).toEqual(['expired', 'expiring', 'valid']);
  });
});
