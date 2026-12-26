import { describe, expect, it } from 'vitest';
import { replaceKnownNames } from './replace-known-names';

const employees = [
  { code: 'S01', firstName: 'Fatou', lastName: 'Diallo' },
  { code: 'S03', firstName: 'Inès', lastName: 'Fabre' },
];

describe('noms connus remplacés par des repères', () => {
  it.each([
    ['Fatou Diallo est absente samedi.', 'S01 est absente samedi.'],
    ['Diallo Fatou est absente.', 'S01 est absente.'],
    ['Mets Fatou à la place d’Inès.', 'Mets S01 à la place d’S03.'],
    ['INES et fabre', 'S03 et S03'],
    ['Ine\u0300s est là', 'S03 est là'],
  ])('%s', (sentence, expected) => {
    expect(replaceKnownNames(sentence, employees)).toBe(expected);
  });

  it('laisse intact un mot qui contient seulement un nom', () => {
    expect(replaceKnownNames('Les fabrells et le fabresque', employees)).toBe(
      'Les fabrells et le fabresque',
    );
  });

  it('lit un point dans un nom comme un simple point', () => {
    const withInitial = [{ code: 'S04', firstName: 'J.', lastName: 'Petit' }];

    expect(replaceKnownNames('J. Petit et Jo Durand', withInitial)).toBe('S04 et Jo Durand');
  });

  it('remplace tous les porteurs d’un même prénom sans désigner la mauvaise personne', () => {
    const homonyms = [...employees, { code: 'S09', firstName: 'Fatou', lastName: 'Sow' }];

    expect(replaceKnownNames('Fatou est absente, pas Fatou Sow.', homonyms)).toBe(
      'S01 ou S09 est absente, pas S09.',
    );
  });
});
