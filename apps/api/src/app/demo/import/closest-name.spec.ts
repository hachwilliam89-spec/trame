import { closestName } from './closest-name';

describe('closestName (US-096)', () => {
  const names = ['Cariste', 'Préparateur de commandes', 'Quai'];

  it.each([
    ['un pluriel', 'Caristes', 'Cariste'],
    ['une lettre oubliée', 'Carste', 'Cariste'],
    ['un accent oublié', 'Preparateur de comandes', 'Préparateur de commandes'],
  ])('retrouve le nom voulu malgré %s', (_label, name, expected) => {
    expect(closestName(name, names)).toBe(expected);
  });

  it.each(['Soudeur', 'Contrôleur', 'Gare'])('ne suggère rien pour « %s »', (name) => {
    expect(closestName(name, names)).toBeUndefined();
  });
});
