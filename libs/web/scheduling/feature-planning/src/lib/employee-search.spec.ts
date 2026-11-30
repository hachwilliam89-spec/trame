import { foundLabel, matchesEmployee } from './employee-search';

describe('recherche d’un salarié', () => {
  it('BDD : ignore les majuscules et les accents', () => {
    expect(matchesEmployee('Inès Fabre', 'ines')).toBe(true);
    expect(matchesEmployee('Inès Fabre', 'FAB')).toBe(true);
    expect(matchesEmployee('Camille Laurent', 'ines')).toBe(false);
  });

  it('garde toute l’équipe pour une recherche vide', () => {
    expect(matchesEmployee('Camille Laurent', '   ')).toBe(true);
  });

  it('annonce le nombre de salariés trouvés', () => {
    expect(foundLabel(0)).toBe('Aucun salarié');
    expect(foundLabel(1)).toBe('1 salarié');
    expect(foundLabel(3)).toBe('3 salariés');
  });
});
