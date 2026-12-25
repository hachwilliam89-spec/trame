import type { DemoScenarioImportV1 } from '@trame/shared/contracts';
import { findImportErrors } from './check-scenario-import';
import { validScenarioImport } from './scenario-import.fixture';
import { summarizeImport } from './summarize-import';

type Change = (scenario: DemoScenarioImportV1) => void;

/** Erreurs d'un import valide auquel on applique une seule modification. */
function errorsAfter(change: Change) {
  const scenario = validScenarioImport();
  change(scenario);
  return findImportErrors(scenario).map(({ pointer, code }) => ({ pointer, code }));
}

/** Ajoute une copie du premier élément : la ligne en double d'un tableau. */
function repeatFirst<Item>(items: Item[]): void {
  items.push(...structuredClone(items.slice(0, 1)));
}

describe('contrôle d’un import (US-096)', () => {
  it('accepte un import cohérent, créneau de nuit compris', () => {
    expect(findImportErrors(validScenarioImport())).toEqual([]);
  });

  it.each<[string, Change, string]>([
    ['poste', ({ positions }) => repeatFirst(positions), '#/positions/2/name'],
    ['créneau', ({ shiftTemplates }) => repeatFirst(shiftTemplates), '#/shiftTemplates/2/label'],
    ['repère', ({ employees }) => repeatFirst(employees), '#/employees/2/code'],
    [
      'habilitation',
      ({ qualifications }) => repeatFirst(qualifications),
      '#/qualifications/1/skill',
    ],
    ['ligne de besoins', ({ needs }) => repeatFirst(needs), '#/needs/2/position'],
    ['absence', ({ absences }) => repeatFirst(absences), '#/absences/1/weekday'],
    [
      'compétence d’un poste',
      ({ positions }) => repeatFirst(positions[0]?.requiredSkills ?? []),
      '#/positions/0/requiredSkills/1',
    ],
  ])('refuse un doublon : %s', (_label, change, pointer) => {
    expect(errorsAfter(change)).toEqual([{ pointer, code: 'duplicate' }]);
  });

  it('reconnaît un doublon malgré la casse et les espaces', () => {
    const errors = errorsAfter(({ positions }) => {
      positions.push({ name: ' cariste ', requiredSkills: [] });
    });

    expect(errors).toEqual([{ pointer: '#/positions/2/name', code: 'duplicate' }]);
  });

  it.each<[string, Change, string]>([
    [
      'repère d’une habilitation',
      ({ qualifications }) =>
        qualifications.push({ employeeCode: 'S99', skill: 'CACES 3', expiresOn: null }),
      '#/qualifications/1/employeeCode',
    ],
    [
      'repère d’une absence',
      ({ absences }) => absences.push({ employeeCode: 'S99', weekday: 'monday' }),
      '#/absences/1/employeeCode',
    ],
    [
      'créneau d’un besoin',
      ({ needs }) => Object.assign(needs[0] ?? {}, { shiftTemplate: 'Soir' }),
      '#/needs/0/shiftTemplate',
    ],
    [
      'poste d’un besoin',
      ({ needs }) => Object.assign(needs[0] ?? {}, { position: 'Caristes' }),
      '#/needs/0/position',
    ],
  ])('refuse une référence inconnue : %s', (_label, change, pointer) => {
    expect(errorsAfter(change)).toEqual([{ pointer, code: 'unknown_reference' }]);
  });

  it.each([
    [
      'un nom proche',
      'Caristes',
      '« Caristes » n’est pas dans votre liste de postes. Vouliez-vous dire « Cariste » ? Sinon, ajoutez ce poste à la feuille Postes.',
    ],
    [
      'un nom sans ressemblance',
      'Soudeur',
      '« Soudeur » n’est pas dans votre liste de postes. Ajoutez ce poste à la feuille Postes.',
    ],
  ])('explique comment corriger un poste inconnu : %s', (_label, position, detail) => {
    const scenario = validScenarioImport();
    Object.assign(scenario.needs[0] ?? {}, { position });

    expect(findImportErrors(scenario)).toEqual([
      { pointer: '#/needs/0/position', detail, code: 'unknown_reference' },
    ]);
  });

  it('retrouve une référence malgré la casse et les espaces', () => {
    const errors = errorsAfter(({ needs, qualifications }) => {
      Object.assign(needs[0] ?? {}, { position: ' CARISTE ' });
      Object.assign(qualifications[0] ?? {}, { employeeCode: 's01' });
    });

    expect(errors).toEqual([]);
  });

  it('refuse une pause qui sort de son créneau', () => {
    const errors = errorsAfter(({ shiftTemplates }) => {
      Object.assign(shiftTemplates[0] ?? {}, {
        break: { startTime: '13:10', durationMinutes: 20 },
      });
    });

    expect(errors).toEqual([
      { pointer: '#/shiftTemplates/0/break/startTime', code: 'break_outside_shift' },
    ]);
  });

  it('refuse un créneau qui finit à l’heure où il commence', () => {
    const errors = errorsAfter(({ shiftTemplates }) => {
      Object.assign(shiftTemplates[0] ?? {}, { endTime: '06:00' });
    });

    expect(errors).toEqual([{ pointer: '#/shiftTemplates/0/endTime', code: 'empty_shift' }]);
  });

  it('refuse un minimum hebdomadaire supérieur au maximum', () => {
    const errors = errorsAfter(({ employees }) => {
      Object.assign(employees[1] ?? {}, { weeklyMinutesMin: 1261 });
    });

    expect(errors).toEqual([
      { pointer: '#/employees/1/weeklyMinutesMin', code: 'minimum_above_maximum' },
    ]);
  });

  it.each<[string, Change]>([
    ['aucune ligne', (scenario) => (scenario.needs = [])],
    [
      'tous les besoins à 0',
      ({ needs }) => {
        for (const need of needs) {
          Object.assign(need.requiredCounts, { monday: 0, tuesday: 0, friday: 0 });
        }
      },
    ],
  ])('refuse une semaine sans besoin : %s', (_label, change) => {
    expect(errorsAfter(change)).toEqual([{ pointer: '#/needs', code: 'no_need' }]);
  });

  it('rend toutes les erreurs ensemble', () => {
    const errors = errorsAfter(({ employees, needs }) => {
      repeatFirst(employees);
      Object.assign(needs[1] ?? {}, { position: 'Caristes' });
    });

    expect(errors.map(({ pointer }) => pointer)).toEqual([
      '#/employees/2/code',
      '#/needs/1/position',
    ]);
  });

  it('résume ce que l’import va créer', () => {
    expect(summarizeImport(validScenarioImport())).toEqual({
      summary: {
        employeeCount: 2,
        positionCount: 2,
        shiftTemplateCount: 2,
        requiredPlaceCount: 4,
      },
      warnings: [],
    });
  });

  it('alerte sur une compétence qu’aucun poste n’exige, sans la refuser', () => {
    const scenario = validScenarioImport();
    scenario.qualifications.push({ employeeCode: 'S02', skill: 'CACES 33', expiresOn: null });

    expect(findImportErrors(scenario)).toEqual([]);
    expect(summarizeImport(scenario).warnings).toEqual([
      {
        pointer: '#/qualifications/1/skill',
        detail: 'Aucun poste n’exige la compétence « CACES 33 ».',
        code: 'unused_skill',
      },
    ]);
  });
});
