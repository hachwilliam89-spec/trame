import { locateInFile } from './locate-in-file';
import type { RowNumbers } from './scenario-template';

const ROW_NUMBERS: RowNumbers = {
  positions: [2, 3],
  shiftTemplates: [2],
  employees: [2, 5],
  qualifications: [2],
  needs: [2, 4],
  absences: [],
};

describe('Place d’une erreur de l’API dans le fichier (US-096)', () => {
  it.each([
    ['#/needs/1/position', { sheet: 'Besoins', row: 4, column: 'Poste' }],
    ['#/employees/1/code', { sheet: 'Équipe', row: 5, column: 'Repère' }],
    ['#/needs/0/requiredCounts/sunday', { sheet: 'Besoins', row: 2, column: 'Dimanche' }],
    [
      '#/shiftTemplates/0/break/startTime',
      { sheet: 'Créneaux', row: 2, column: 'Début de la pause' },
    ],
    ['#/positions/1/requiredSkills/2', { sheet: 'Postes', row: 3, column: 'Compétences exigées' }],
    ['#/shiftTemplates/0', { sheet: 'Créneaux', row: 2, column: undefined }],
    ['#/needs', { sheet: 'Besoins', row: undefined, column: undefined }],
  ])('traduit %s', (pointer, expected) => {
    expect(locateInFile(pointer, ROW_NUMBERS)).toEqual(expected);
  });

  it('ne désigne aucune feuille pour une erreur hors du fichier', () => {
    expect(locateInFile('#/unknown/0', ROW_NUMBERS)).toEqual({
      sheet: undefined,
      row: undefined,
      column: undefined,
    });
  });
});
