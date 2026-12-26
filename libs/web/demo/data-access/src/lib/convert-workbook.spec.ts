import type { Cell, CellValue, Workbook } from './workbook';
import { convertWorkbook } from './convert-workbook';
import type { FilePlace } from './locate-in-file';

type SheetValues = CellValue[][];

/** Le plus petit fichier valide : un poste, un créneau, une personne, un besoin. */
function validSheets(): Record<string, SheetValues> {
  return {
    'Lisez-moi': [['Modèle d’import Trame'], ['Version du modèle : 1']],
    Postes: [
      ['Poste', 'Compétences exigées'],
      ['Cariste', 'CACES 3 ; Sécurité'],
    ],
    Créneaux: [
      ['Créneau', 'Début', 'Fin', 'Début de la pause', 'Durée de la pause (min)'],
      ['Matin', '06:00', '13:20', '10:00', 20],
    ],
    Équipe: [
      ['Repère', 'Heures min par semaine', 'Heures max par semaine'],
      ['S01', 28, 35.5],
    ],
    Habilitations: [
      ['Repère', 'Compétence', "Valable jusqu'au"],
      ['S01', 'CACES 3', null],
    ],
    Besoins: [
      ['Créneau', 'Poste', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'],
      ['Matin', 'Cariste', 1, 2, null, 0, 1, 1, null],
    ],
    Absences: [['Repère', 'Jour']],
  };
}

function workbookOf(sheets: Record<string, SheetValues>): Workbook {
  const workbook = new Map<string, Cell[][]>();
  for (const [name, rows] of Object.entries(sheets)) {
    const cells = rows.map((row) => row.map((value) => ({ value, hasFormula: false })));
    workbook.set(name, cells);
  }
  return workbook;
}

/** Le fichier valide, avec une valeur changée. La ligne est celle d'Excel, la colonne part de 0. */
function readWith(sheet: string, row: number, columnIndex: number, value: CellValue) {
  const sheets = validSheets();
  const rows = sheets[sheet] ?? [];
  rows[row - 1] = [...(rows[row - 1] ?? [])];
  const changedRow = rows[row - 1];
  if (changedRow) changedRow[columnIndex] = value;
  return convertWorkbook(workbookOf(sheets));
}

describe('Conversion du modèle Excel (US-096)', () => {
  it('convertit les feuilles vers le contrat d’import', () => {
    expect(convertWorkbook(workbookOf(validSheets()))).toEqual({
      kind: 'read',
      scenario: {
        templateVersion: 1,
        positions: [{ name: 'Cariste', requiredSkills: ['CACES 3', 'Sécurité'] }],
        shiftTemplates: [
          {
            label: 'Matin',
            startTime: '06:00',
            endTime: '13:20',
            break: { startTime: '10:00', durationMinutes: 20 },
          },
        ],
        employees: [{ code: 'S01', weeklyMinutesMin: 1680, weeklyMinutesMax: 2130 }],
        qualifications: [{ employeeCode: 'S01', skill: 'CACES 3', expiresOn: null }],
        needs: [
          {
            shiftTemplate: 'Matin',
            position: 'Cariste',
            requiredCounts: {
              monday: 1,
              tuesday: 2,
              wednesday: 0,
              thursday: 0,
              friday: 1,
              saturday: 1,
              sunday: 0,
            },
          },
        ],
        absences: [],
      },
      rowNumbers: {
        positions: [2],
        shiftTemplates: [2],
        employees: [2],
        qualifications: [2],
        needs: [2],
        absences: [],
      },
    });
  });

  it('refuse un nom de salarié, avec la consigne d’utiliser un repère', () => {
    expect(readWith('Équipe', 2, 0, 'Julie Martin')).toEqual({
      kind: 'invalid',
      problems: [
        {
          sheet: 'Équipe',
          row: 2,
          column: 'Repère',
          message:
            'Un repère a une à trois lettres, puis un à quatre chiffres, comme S01. Aucun nom.',
        },
      ],
    });
  });

  it.each<{
    description: string;
    columnIndex: number;
    value: CellValue;
    place: FilePlace;
    message: string;
  }>([
    {
      description: 'un besoin de 1,5 personne',
      columnIndex: 2,
      value: 1.5,
      place: { sheet: 'Besoins', row: 2, column: 'Lundi' },
      message: 'Écrivez un nombre entier de personnes, comme 2. Laissez vide sans besoin.',
    },
    {
      description: 'un besoin écrit en lettres',
      columnIndex: 2,
      value: 'deux',
      place: { sheet: 'Besoins', row: 2, column: 'Lundi' },
      message: 'Écrivez un nombre entier de personnes, comme 2. Laissez vide sans besoin.',
    },
    {
      description: 'un texte qui commence par =',
      columnIndex: 1,
      value: '=A1',
      place: { sheet: 'Besoins', row: 2, column: 'Poste' },
      message: 'Ce texte ne peut pas commencer par =, +, - ou @.',
    },
    {
      description: 'une heure impossible',
      columnIndex: 1,
      value: '25:00',
      place: { sheet: 'Créneaux', row: 2, column: 'Début' },
      message: 'Écrivez une heure, comme 06:00.',
    },
    {
      description: 'une heure absente',
      columnIndex: 2,
      value: null,
      place: { sheet: 'Créneaux', row: 2, column: 'Fin' },
      message: 'Écrivez une heure, comme 06:00.',
    },
    {
      description: 'une pause sans durée',
      columnIndex: 4,
      value: 0,
      place: { sheet: 'Créneaux', row: 2, column: 'Durée de la pause (min)' },
      message: 'Écrivez un nombre entier de minutes, comme 20.',
    },
    {
      description: 'plus d’heures que la semaine n’en compte',
      columnIndex: 2,
      value: 169,
      place: { sheet: 'Équipe', row: 2, column: 'Heures max par semaine' },
      message: 'Écrivez un nombre d’heures jusqu’à 168, comme 35 ou 35,5.',
    },
    {
      description: 'une date qui n’existe pas',
      columnIndex: 2,
      value: '31/02/2028',
      place: { sheet: 'Habilitations', row: 2, column: "Valable jusqu'au" },
      message: 'Écrivez une date, comme 30/06/2028. Laissez vide sans expiration.',
    },
  ])('désigne la cellule : $description', ({ columnIndex, value, place, message }) => {
    expect(readWith(String(place.sheet), 2, columnIndex, value)).toEqual({
      kind: 'invalid',
      problems: [{ ...place, message }],
    });
  });

  it('désigne un jour d’absence inconnu', () => {
    const sheets = validSheets();
    sheets['Absences']?.push(['S01', 'Mercredy']);

    expect(convertWorkbook(workbookOf(sheets))).toEqual({
      kind: 'invalid',
      problems: [
        {
          sheet: 'Absences',
          row: 2,
          column: 'Jour',
          message: 'Écrivez un jour de la semaine, comme Mercredi.',
        },
      ],
    });
  });

  it.each<[string, CellValue]>([
    ['une heure saisie dans Excel', new Date('1899-12-31T06:00:00.000Z')],
    ['une heure arrondie par Excel', new Date('1899-12-31T05:59:59.999Z')],
    ['une heure sans zéro', '6:00'],
  ])('lit %s', (_description, value) => {
    expect(readWith('Créneaux', 2, 1, value)).toMatchObject({
      kind: 'read',
      scenario: { shiftTemplates: [{ startTime: '06:00' }] },
    });
  });

  it.each<[string, CellValue]>([
    ['une date d’Excel', new Date('2028-06-30T00:00:00.000Z')],
    ['une date écrite en texte', '30/06/2028'],
  ])('lit %s', (_description, value) => {
    expect(readWith('Habilitations', 2, 2, value)).toMatchObject({
      kind: 'read',
      scenario: { qualifications: [{ expiresOn: '2028-06-30' }] },
    });
  });

  it('refuse une heure saisie à la place d’une date', () => {
    expect(readWith('Habilitations', 2, 2, new Date('1899-12-31T06:00:00.000Z'))).toMatchObject({
      kind: 'invalid',
      problems: [{ sheet: 'Habilitations', row: 2 }],
    });
  });

  it('accepte un nombre enregistré comme du texte, avec une virgule', () => {
    expect(readWith('Équipe', 2, 2, '35,5')).toMatchObject({
      kind: 'read',
      scenario: { employees: [{ weeklyMinutesMax: 2130 }] },
    });
  });

  it('donne toutes les erreurs ensemble, avec les lignes du fichier malgré les lignes vides', () => {
    const sheets = validSheets();
    sheets['Équipe']?.push([null, null, null], ['Julie', 20, 35]);
    sheets['Besoins']?.push(['Matin', '@Cariste', 1, 1, 1, 1, 1, 1, 1]);

    const reading = convertWorkbook(workbookOf(sheets));

    expect(reading).toMatchObject({
      kind: 'invalid',
      problems: [
        { sheet: 'Équipe', row: 4, column: 'Repère' },
        { sheet: 'Besoins', row: 3, column: 'Poste' },
      ],
    });
  });

  it('refuse 41 salariés en désignant la feuille', () => {
    const sheets = validSheets();
    for (let index = 2; index <= 41; index++) {
      sheets['Équipe']?.push([`S${String(index)}`, 20, 35]);
    }

    expect(convertWorkbook(workbookOf(sheets))).toEqual({
      kind: 'invalid',
      problems: [
        {
          sheet: 'Équipe',
          row: undefined,
          column: undefined,
          message: "L'import accepte au plus 40 salariés.",
        },
      ],
    });
  });

  it('demande au moins une ligne quand une feuille obligatoire est vide', () => {
    const sheets = validSheets();
    sheets['Postes'] = [['Poste', 'Compétences exigées']];

    expect(convertWorkbook(workbookOf(sheets))).toMatchObject({
      kind: 'invalid',
      problems: [{ sheet: 'Postes', message: 'Remplissez au moins une ligne de cette feuille.' }],
    });
  });

  it('ne garde pas une colonne ajoutée par le visiteur : elle ne sera jamais envoyée', () => {
    const sheets = validSheets();
    sheets['Équipe'] = [
      ['Nom', 'Repère', 'Heures min par semaine', 'Heures max par semaine'],
      ['Julie Martin', 'S01', 28, 35],
    ];

    const reading = convertWorkbook(workbookOf(sheets));

    expect(reading.kind).toBe('read');
    expect(JSON.stringify(reading)).not.toContain('Julie');
  });

  it('nomme la feuille absente', () => {
    const { Équipe: _removed, ...sheets } = validSheets();

    expect(convertWorkbook(workbookOf(sheets))).toEqual({
      kind: 'refused',
      reason: 'missing-sheet',
      sheet: 'Équipe',
    });
  });

  it('nomme la colonne absente', () => {
    const sheets = validSheets();
    sheets['Absences'] = [['Repère', 'Date']];

    expect(convertWorkbook(workbookOf(sheets))).toEqual({
      kind: 'refused',
      reason: 'missing-column',
      sheet: 'Absences',
      column: 'Jour',
    });
  });

  it.each([
    ['une autre version', [['Modèle'], ['Version du modèle : 2']]],
    ['aucune version', [['Modèle']]],
  ])('demande le modèle actuel pour %s', (_description, readMe) => {
    const sheets = { ...validSheets(), 'Lisez-moi': readMe };

    expect(convertWorkbook(workbookOf(sheets))).toEqual({
      kind: 'refused',
      reason: 'unknown-version',
    });
  });

  it('demande le modèle actuel pour un classeur sans rapport', () => {
    expect(convertWorkbook(workbookOf({ Feuil1: [['Bonjour']] }))).toEqual({
      kind: 'refused',
      reason: 'unknown-version',
    });
  });
});
