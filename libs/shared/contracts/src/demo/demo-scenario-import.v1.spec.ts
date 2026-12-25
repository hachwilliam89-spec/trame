import { z } from 'zod';
import {
  demoScenarioImportCheckV1,
  type DemoScenarioImportV1,
  demoScenarioImportV1,
} from './demo-scenario-import.v1';

const EVERY_DAY = {
  monday: 1,
  tuesday: 1,
  wednesday: 1,
  thursday: 1,
  friday: 1,
  saturday: 0,
  sunday: 0,
};

function scenarioOf(employeeCount: number): DemoScenarioImportV1 {
  return {
    templateVersion: 1,
    positions: [{ name: 'Cariste', requiredSkills: ['CACES 3'] }],
    shiftTemplates: [
      {
        label: 'Matin',
        startTime: '06:00',
        endTime: '13:20',
        break: { startTime: '10:00', durationMinutes: 20 },
      },
    ],
    employees: Array.from({ length: employeeCount }, (_, index) => ({
      code: `S${String(index + 1)}`,
      weeklyMinutesMin: 1680,
      weeklyMinutesMax: 2100,
    })),
    qualifications: [{ employeeCode: 'S1', skill: 'CACES 3', expiresOn: null }],
    needs: [{ shiftTemplate: 'Matin', position: 'Cariste', requiredCounts: { ...EVERY_DAY } }],
    absences: [{ employeeCode: 'S1', weekday: 'wednesday' }],
  };
}

/** Chemins refusés d'un import valide auquel on applique une seule modification. */
function refusedPaths(change: (scenario: DemoScenarioImportV1) => void): string[] {
  const scenario = scenarioOf(2);
  change(scenario);
  const result = demoScenarioImportV1.safeParse(scenario);
  return (result.error?.issues ?? []).map(({ path }) => path.join('/'));
}

describe('contrat des données importées (US-096)', () => {
  it.each([demoScenarioImportV1, demoScenarioImportCheckV1])(
    'exporte le schéma échangé en JSON Schema (ADR-0018)',
    (schema) => {
      expect(() => z.toJSONSchema(schema, { io: 'input', target: 'draft-2020-12' })).not.toThrow();
    },
  );

  it('accepte 40 salariés et en refuse 41, avec la limite', () => {
    expect(demoScenarioImportV1.safeParse(scenarioOf(40)).success).toBe(true);

    const refused = demoScenarioImportV1.safeParse(scenarioOf(41));
    expect(refused.error?.issues.map(({ message }) => message)).toEqual([
      "L'import accepte au plus 40 salariés.",
    ]);
  });

  it.each(['Julie Martin', 'Julie', 'S', '001', 'ABCD1', 'S12345', ''])(
    'refuse « %s » comme repère de salarié',
    (code) => {
      expect(refusedPaths(({ employees }) => Object.assign(employees[0] ?? {}, { code }))).toEqual([
        'employees/0/code',
      ]);
    },
  );

  it.each(['=1+1', '+33', '-Cariste', '@SUM', '  =1+1'])(
    'refuse « %s », qui commencerait une formule',
    (name) => {
      expect(refusedPaths(({ positions }) => Object.assign(positions[0] ?? {}, { name }))).toEqual([
        'positions/0/name',
      ]);
    },
  );

  it('refuse un nom, un motif d’absence ou tout autre champ inconnu', () => {
    const withLastName = refusedPaths(({ employees }) =>
      Object.assign(employees[0] ?? {}, { lastName: 'Martin' }),
    );
    const withReason = refusedPaths(({ absences }) =>
      Object.assign(absences[0] ?? {}, { reason: 'SICK_LEAVE' }),
    );

    expect(withLastName).toEqual(['employees/0']);
    expect(withReason).toEqual(['absences/0']);
  });

  it('refuse un besoin de 1,5 personne et une version de modèle inconnue', () => {
    const withHalfPerson = refusedPaths(({ needs }) =>
      Object.assign(needs[0]?.requiredCounts ?? {}, { monday: 1.5 }),
    );
    const withUnknownVersion = refusedPaths((scenario) =>
      Object.assign(scenario, { templateVersion: 2 }),
    );

    expect(withHalfPerson).toEqual(['needs/0/requiredCounts/monday']);
    expect(withUnknownVersion).toEqual(['templateVersion']);
  });
});
