import { importedWarehouse } from './imported-warehouse';
import { validScenarioImport } from './scenario-import.fixture';

const MONDAY = Temporal.PlainDate.from('2026-12-28');
const LOADED_ON = Temporal.PlainDate.from('2026-12-26');
const date = (text: string): Temporal.PlainDate => Temporal.PlainDate.from(text);
const time = (text: string): Temporal.PlainTime => Temporal.PlainTime.from(text);

describe('importedWarehouse (US-096)', () => {
  it('décrit un site à Paris et les salariés par leur repère', () => {
    const { site, employees } = importedWarehouse(validScenarioImport())(MONDAY, LOADED_ON);

    expect(site).toEqual({ code: 'DEMO', name: 'Entrepôt importé', timeZone: 'Europe/Paris' });
    expect(employees).toEqual([
      {
        firstName: 'Salarié',
        lastName: 'S01',
        qualifications: [{ skill: 'caces 3', expiresOn: date('2028-06-30') }],
        contract: { weeklyMinutesMin: 1680, weeklyMinutesMax: 2100, startsOn: LOADED_ON },
        absentOn: [],
      },
      {
        firstName: 'Salarié',
        lastName: 'S02',
        qualifications: [],
        contract: { weeklyMinutesMin: 840, weeklyMinutesMax: 1260, startsOn: LOADED_ON },
        absentOn: [date('2026-12-30')],
      },
    ]);
  });

  it('garde les créneaux du fichier, y compris un créneau de nuit', () => {
    const { shiftTemplates } = importedWarehouse(validScenarioImport())(MONDAY, LOADED_ON);

    expect(shiftTemplates[1]).toEqual({
      key: 'nuit',
      label: 'Nuit',
      start: time('22:00'),
      end: time('05:20'),
      break: { start: time('02:00'), durationMinutes: 20 },
    });
  });

  it('place chaque besoin à sa date, sans les jours à zéro', () => {
    const { needs } = importedWarehouse(validScenarioImport())(MONDAY, LOADED_ON);

    expect(needs).toEqual([
      { date: MONDAY, shift: 'matin', position: 'cariste', requiredCount: 2 },
      { date: date('2026-12-29'), shift: 'matin', position: 'cariste', requiredCount: 1 },
      { date: date('2027-01-01'), shift: 'nuit', position: 'contrôleur qualité', requiredCount: 1 },
    ]);
  });

  it('relie les noms écrits avec une autre casse ou une espace en trop', () => {
    const scenario = validScenarioImport();
    Object.assign(scenario.qualifications[0] ?? {}, { employeeCode: 's01', skill: ' caces 3 ' });
    Object.assign(scenario.needs[0] ?? {}, { position: 'CARISTE' });

    const warehouse = importedWarehouse(scenario)(MONDAY, LOADED_ON);

    expect(warehouse.skills).toEqual([{ key: 'caces 3', name: 'CACES 3' }]);
    expect(warehouse.employees[0]?.qualifications).toHaveLength(1);
    expect(warehouse.needs[0]?.position).toBe(warehouse.positions[0]?.key);
  });

  it('crée aussi une compétence qu’aucun poste n’exige, et garde une habilitation sans date', () => {
    const scenario = validScenarioImport();
    scenario.qualifications.push({ employeeCode: 'S02', skill: 'CACES 33', expiresOn: null });

    const { skills, employees } = importedWarehouse(scenario)(MONDAY, LOADED_ON);

    expect(skills.map(({ name }) => name)).toEqual(['CACES 3', 'CACES 33']);
    expect(employees[1]?.qualifications).toEqual([{ skill: 'caces 33', expiresOn: undefined }]);
  });
});
