import { readFileSync } from 'node:fs';
import { readScenarioFile } from './read-scenario-file';

const TEMPLATE = '../../assets/modele-trame-v1.xlsx';
const TYPED_IN_EXCEL = './fixtures/saisie-dans-excel.xlsx';

function bytesOf(relativePath: string): ArrayBuffer {
  const content = readFileSync(new URL(relativePath, import.meta.url));
  return new Uint8Array(content).buffer;
}

function bytesOfText(text: string): ArrayBuffer {
  return new Uint8Array(new TextEncoder().encode(text)).buffer;
}

describe('Lecture d’un fichier Excel (US-096)', () => {
  it('accepte le modèle fourni, sans modification', async () => {
    const reading = await readScenarioFile(bytesOf(TEMPLATE));

    expect(reading).toMatchObject({
      kind: 'read',
      scenario: {
        templateVersion: 1,
        shiftTemplates: [
          {
            label: 'Matin',
            startTime: '06:00',
            endTime: '13:20',
            break: { startTime: '10:00', durationMinutes: 20 },
          },
          { label: 'Après-midi' },
        ],
        absences: [{ employeeCode: 'S05', weekday: 'wednesday' }],
      },
    });
    if (reading.kind !== 'read') return;
    expect(reading.scenario.positions).toHaveLength(4);
    expect(reading.scenario.employees).toHaveLength(10);
    expect(reading.scenario.qualifications).toContainEqual({
      employeeCode: 'S03',
      skill: 'CACES R489 catégorie 3',
      expiresOn: '2028-06-30',
    });
  });

  it('lit les heures qu’Excel a converties, et garde le numéro des lignes sous une ligne vide', async () => {
    const reading = await readScenarioFile(bytesOf(TYPED_IN_EXCEL));

    // La seule erreur est la formule : les heures converties et le nombre écrit en texte passent.
    expect(reading).toEqual({
      kind: 'invalid',
      problems: [
        {
          sheet: 'Équipe',
          row: 2,
          column: 'Heures max par semaine',
          message: 'Remplacez la formule par sa valeur.',
        },
      ],
    });
  });

  it.each([
    ['un fichier qui n’est pas un classeur', bytesOfText('Repère;Jour')],
    ['un fichier vide', new ArrayBuffer(0)],
    ['une archive abîmée', bytesOf(TEMPLATE).slice(0, 4000)],
  ])('dit que le fichier n’a pas pu être lu : %s', async (_description, bytes) => {
    expect(await readScenarioFile(bytes)).toEqual({ kind: 'refused', reason: 'unreadable' });
  });

  it('reconnaît un ancien fichier .xls renommé en .xlsx', async () => {
    const legacySignature = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
    const bytes = new Uint8Array(1024);
    bytes.set(legacySignature);

    expect(await readScenarioFile(bytes.buffer)).toEqual({
      kind: 'refused',
      reason: 'wrong-format',
    });
  });
});
