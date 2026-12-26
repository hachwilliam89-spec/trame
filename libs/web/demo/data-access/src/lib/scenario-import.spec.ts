import type { DemoScenarioImportV1, DemoSessionV1 } from '@trame/shared/contracts/demo';
import { DemoHttpError } from '@trame/web/auth/data-access';
import { ImportedDataError } from './scenario-import-api';
import type { ScenarioFileReading } from './scenario-file-reading';
import { ScenarioImport, type ScenarioImportGateway } from './scenario-import';

const SESSION: DemoSessionV1 = {
  siteId: '0190f0a0-0000-7000-8000-0000000000d2',
  weekStartsOn: '2026-12-28',
  expiresAt: '2026-12-27T10:00:00Z',
};
const SCENARIO = {
  absences: [{ employeeCode: 'S05', weekday: 'wednesday' }],
} as unknown as DemoScenarioImportV1;
const READ: ScenarioFileReading = {
  kind: 'read',
  scenario: SCENARIO,
  rowNumbers: {
    positions: [2],
    shiftTemplates: [2],
    employees: [2],
    qualifications: [2, 4],
    needs: [2, 3, 4],
    absences: [2],
  },
};
const SUMMARY = {
  employeeCount: 10,
  positionCount: 4,
  shiftTemplateCount: 2,
  requiredPlaceCount: 45,
};
const FILE = new File([], 'equipe.xlsx');

function setUp() {
  let count = 0;
  const reader = { read: vi.fn(async (_file: File): Promise<ScenarioFileReading> => READ) };
  const api = {
    check: vi.fn<ScenarioImportGateway['check']>(async () => ({ summary: SUMMARY, warnings: [] })),
    import: vi.fn<ScenarioImportGateway['import']>(async () => SESSION),
  };
  const visit = { adopt: vi.fn(), end: vi.fn() };
  const scenarioImport = new ScenarioImport(
    reader,
    api,
    visit,
    () => `cle-${String((count += 1))}`,
  );
  return { reader, api, visit, scenarioImport };
}

describe('Parcours de l’import (US-096)', () => {
  it('Import réussi : résume le fichier sans rien changer, puis remplace après confirmation', async () => {
    const { api, visit, scenarioImport } = setUp();

    await scenarioImport.choose(FILE);

    expect(scenarioImport.step()).toEqual({
      kind: 'confirming',
      summary: SUMMARY,
      absenceCount: 1,
      warnings: [],
      isImporting: false,
      failure: undefined,
    });
    expect(api.import).not.toHaveBeenCalled();
    expect(visit.adopt).not.toHaveBeenCalled();

    await expect(scenarioImport.confirm()).resolves.toEqual(SESSION);
    expect(api.import).toHaveBeenCalledExactlyOnceWith(SCENARIO, 'cle-1');
    expect(visit.adopt).toHaveBeenCalledExactlyOnceWith(SESSION);
  });

  it('Nom de salarié refusé : montre les points à corriger sans rien envoyer', async () => {
    const { reader, api, scenarioImport } = setUp();
    const problems = [{ sheet: 'Équipe', row: 5, column: 'Repère', message: 'Aucun nom.' }];
    reader.read.mockResolvedValue({ kind: 'invalid', problems });

    await scenarioImport.choose(FILE);

    expect(scenarioImport.step()).toEqual({ kind: 'correcting', problems });
    expect(api.check).not.toHaveBeenCalled();
  });

  it('Fichier non accepté : revient au choix, avec la raison', async () => {
    const { reader, scenarioImport } = setUp();
    reader.read.mockResolvedValue({ kind: 'refused', reason: 'too-large' });

    await scenarioImport.choose(FILE);

    expect(scenarioImport.step()).toEqual({
      kind: 'choosing',
      refusal: { kind: 'refused', reason: 'too-large' },
      fileName: 'equipe.xlsx',
    });
  });

  it('situe dans le fichier les erreurs trouvées par l’API', async () => {
    const { api, scenarioImport } = setUp();
    api.check.mockRejectedValue(
      new ImportedDataError([{ pointer: '#/needs/2/position', detail: 'Poste inconnu.' }]),
    );

    await scenarioImport.choose(FILE);

    expect(scenarioImport.step()).toEqual({
      kind: 'correcting',
      problems: [{ sheet: 'Besoins', row: 4, column: 'Poste', message: 'Poste inconnu.' }],
    });
  });

  it('Compétence sans usage : situe l’alerte et laisse confirmer', async () => {
    const { api, scenarioImport } = setUp();
    api.check.mockResolvedValue({
      summary: SUMMARY,
      warnings: [
        { pointer: '#/qualifications/1/skill', detail: 'Sans usage.', code: 'unused_skill' },
      ],
    });

    await scenarioImport.choose(FILE);

    expect(scenarioImport.step()).toMatchObject({
      kind: 'confirming',
      warnings: [{ sheet: 'Habilitations', row: 4, column: 'Compétence', message: 'Sans usage.' }],
    });
  });

  it('dit que le contrôle n’a pas abouti, sans perdre la main', async () => {
    const { api, scenarioImport } = setUp();
    api.check.mockRejectedValue(new TypeError('réseau'));

    await scenarioImport.choose(FILE);

    expect(scenarioImport.step()).toEqual({ kind: 'choosing', failure: { kind: 'unavailable' } });
  });

  it('Import interrompu : garde le résumé, et réessaie avec la même clé', async () => {
    const { api, visit, scenarioImport } = setUp();
    api.import.mockRejectedValueOnce(new TypeError('réseau'));
    await scenarioImport.choose(FILE);

    await expect(scenarioImport.confirm()).resolves.toBeUndefined();
    expect(scenarioImport.step()).toMatchObject({
      kind: 'confirming',
      isImporting: false,
      failure: { kind: 'unavailable' },
    });
    expect(visit.adopt).not.toHaveBeenCalled();

    await scenarioImport.confirm();
    expect(api.import.mock.calls.map(([, key]) => key)).toEqual(['cle-1', 'cle-1']);
  });

  it('change de clé quand la tentative est trop ancienne pour être reprise', async () => {
    const { api, scenarioImport } = setUp();
    api.import.mockRejectedValueOnce(new DemoHttpError(409));
    await scenarioImport.choose(FILE);

    await scenarioImport.confirm();
    await scenarioImport.confirm();

    expect(api.import.mock.calls.map(([, key]) => key)).toEqual(['cle-1', 'cle-2']);
  });

  it('prend une nouvelle clé pour un autre fichier', async () => {
    const { api, scenarioImport } = setUp();
    api.import.mockRejectedValueOnce(new TypeError('réseau'));
    await scenarioImport.choose(FILE);
    await scenarioImport.confirm();

    await scenarioImport.choose(FILE);
    await scenarioImport.confirm();

    expect(api.import.mock.calls.map(([, key]) => key)).toEqual(['cle-1', 'cle-2']);
  });

  it('n’importe qu’une fois pour un double clic', async () => {
    const { api, scenarioImport } = setUp();
    await scenarioImport.choose(FILE);

    await Promise.all([scenarioImport.confirm(), scenarioImport.confirm()]);

    expect(api.import).toHaveBeenCalledOnce();
  });

  it.each([401, 404])('annonce la fin de la démonstration sur une réponse %i', async (status) => {
    const { api, visit, scenarioImport } = setUp();
    api.check.mockRejectedValue(new DemoHttpError(status));

    await scenarioImport.choose(FILE);

    expect(visit.end).toHaveBeenCalledOnce();
  });

  it('oublie un contrôle annulé, même si sa réponse arrive ensuite', async () => {
    const { api, reader, scenarioImport } = setUp();
    let finishReading: (reading: ScenarioFileReading) => void = () => undefined;
    reader.read.mockReturnValue(new Promise((resolve) => (finishReading = resolve)));

    const choice = scenarioImport.choose(FILE);
    expect(scenarioImport.step()).toEqual({
      kind: 'checking',
      fileName: 'equipe.xlsx',
      isFileRead: false,
    });
    scenarioImport.restart();
    finishReading(READ);
    await choice;

    expect(scenarioImport.step()).toEqual({ kind: 'choosing' });
    expect(api.check).not.toHaveBeenCalled();
  });
});
