import type { DemoScenarioImportV1 } from '@trame/shared/contracts';

const NO_NEED = {
  monday: 0,
  tuesday: 0,
  wednesday: 0,
  thursday: 0,
  friday: 0,
  saturday: 0,
  sunday: 0,
};

/** Import valide et court, réservé aux tests : deux salariés, deux postes, deux créneaux. */
export function validScenarioImport(): DemoScenarioImportV1 {
  return {
    templateVersion: 1,
    positions: [
      { name: 'Cariste', requiredSkills: ['CACES 3'] },
      { name: 'Contrôleur qualité', requiredSkills: [] },
    ],
    shiftTemplates: [
      {
        label: 'Matin',
        startTime: '06:00',
        endTime: '13:20',
        break: { startTime: '10:00', durationMinutes: 20 },
      },
      {
        label: 'Nuit',
        startTime: '22:00',
        endTime: '05:20',
        break: { startTime: '02:00', durationMinutes: 20 },
      },
    ],
    employees: [
      { code: 'S01', weeklyMinutesMin: 1680, weeklyMinutesMax: 2100 },
      { code: 'S02', weeklyMinutesMin: 840, weeklyMinutesMax: 1260 },
    ],
    qualifications: [{ employeeCode: 'S01', skill: 'CACES 3', expiresOn: '2028-06-30' }],
    needs: [
      {
        shiftTemplate: 'Matin',
        position: 'Cariste',
        requiredCounts: { ...NO_NEED, monday: 2, tuesday: 1 },
      },
      {
        shiftTemplate: 'Nuit',
        position: 'Contrôleur qualité',
        requiredCounts: { ...NO_NEED, friday: 1 },
      },
    ],
    absences: [{ employeeCode: 'S02', weekday: 'wednesday' }],
  };
}

export function employeesOf(count: number): DemoScenarioImportV1['employees'] {
  return Array.from({ length: count }, (_, index) => ({
    code: `ABC${String(1000 + index)}`,
    weeklyMinutesMin: 1680,
    weeklyMinutesMax: 2100,
  }));
}

/** Toutes les tables pleines, avec les noms les plus longs que le contrat accepte. */
export function largestScenarioImport(): DemoScenarioImportV1 {
  const longName = (prefix: string, index: number, length: number) =>
    `${prefix}${String(index)} `.padEnd(length, 'x');
  const employees = employeesOf(40);
  const skills = Array.from({ length: 5 }, (_, index) => longName('Compétence', index, 100));
  const positions = Array.from({ length: 10 }, (_, index) => ({
    name: longName('Poste', index, 100),
    requiredSkills: skills,
  }));
  const shiftTemplates = Array.from({ length: 6 }, (_, index) => ({
    label: longName('Créneau', index, 50),
    startTime: '06:00',
    endTime: '13:20',
    break: { startTime: '10:00', durationMinutes: 20 },
  }));
  const weekdays = [
    'monday',
    'tuesday',
    'wednesday',
    'thursday',
    'friday',
    'saturday',
    'sunday',
  ] as const;
  return {
    templateVersion: 1,
    positions,
    shiftTemplates,
    employees,
    qualifications: employees.flatMap(({ code }) =>
      skills.map((skill) => ({ employeeCode: code, skill, expiresOn: '2028-06-30' })),
    ),
    needs: positions.flatMap(({ name }) =>
      shiftTemplates.map(({ label }) => ({
        shiftTemplate: label,
        position: name,
        requiredCounts: {
          monday: 999,
          tuesday: 999,
          wednesday: 999,
          thursday: 999,
          friday: 999,
          saturday: 999,
          sunday: 999,
        },
      })),
    ),
    absences: employees.flatMap(({ code }) =>
      weekdays.map((weekday) => ({ employeeCode: code, weekday })),
    ),
  };
}
