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
