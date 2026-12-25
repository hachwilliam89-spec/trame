import type { DemoScenarioImportV1 } from '@trame/shared/contracts';
import {
  DEMO_TIME_ZONE,
  type DemoEmployee,
  type DemoNeed,
  type DemoWarehouse,
  type DemoWarehouseBuilder,
} from '../demo-warehouse';
import { comparableName } from './comparable-name';

type Weekday = DemoScenarioImportV1['absences'][number]['weekday'];

const WEEKDAYS: readonly Weekday[] = [
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
];

/**
 * L'entrepôt décrit par un import déjà contrôlé (US-096). Les lignes du fichier se désignent par
 * leur nom : sa forme comparable sert de clé, comme pendant le contrôle.
 */
export function importedWarehouse(scenario: DemoScenarioImportV1): DemoWarehouseBuilder {
  return (weekStartsOn, loadedOn) => ({
    site: { code: 'DEMO', name: 'Entrepôt importé', timeZone: DEMO_TIME_ZONE },
    skills: importedSkills(scenario),
    positions: scenario.positions.map(({ name, requiredSkills }) => ({
      key: comparableName(name),
      name: name.trim(),
      skills: requiredSkills.map(comparableName),
    })),
    shiftTemplates: importedShiftTemplates(scenario),
    employees: importedEmployees(scenario, weekStartsOn, loadedOn),
    needs: importedNeeds(scenario, weekStartsOn),
  });
}

/** Les compétences n'ont pas de feuille : celles des postes d'abord, puis celles des salariés. */
function importedSkills({
  positions,
  qualifications,
}: DemoScenarioImportV1): DemoWarehouse['skills'] {
  const names = [
    ...positions.flatMap(({ requiredSkills }) => requiredSkills),
    ...qualifications.map(({ skill }) => skill),
  ];
  const nameByKey = new Map<string, string>();
  for (const name of names) {
    const key = comparableName(name);
    if (!nameByKey.has(key)) {
      nameByKey.set(key, name.trim());
    }
  }
  return Array.from(nameByKey, ([key, name]) => ({ key, name }));
}

function importedShiftTemplates({
  shiftTemplates,
}: DemoScenarioImportV1): DemoWarehouse['shiftTemplates'] {
  return shiftTemplates.map((shiftTemplate) => ({
    key: comparableName(shiftTemplate.label),
    label: shiftTemplate.label.trim(),
    start: Temporal.PlainTime.from(shiftTemplate.startTime),
    end: Temporal.PlainTime.from(shiftTemplate.endTime),
    break: {
      start: Temporal.PlainTime.from(shiftTemplate.break.startTime),
      durationMinutes: shiftTemplate.break.durationMinutes,
    },
  }));
}

/** Un salarié importé n'a pas de nom : l'écran affiche « Salarié S01 ». */
function importedEmployees(
  scenario: DemoScenarioImportV1,
  weekStartsOn: Temporal.PlainDate,
  loadedOn: Temporal.PlainDate,
): DemoEmployee[] {
  return scenario.employees.map(({ code, weeklyMinutesMin, weeklyMinutesMax }) => {
    const isSameEmployee = (row: { employeeCode: string }): boolean =>
      comparableName(row.employeeCode) === comparableName(code);
    return {
      firstName: 'Salarié',
      lastName: code,
      qualifications: scenario.qualifications
        .filter(isSameEmployee)
        .map(({ skill, expiresOn }) => ({
          skill: comparableName(skill),
          expiresOn: expiresOn === null ? undefined : Temporal.PlainDate.from(expiresOn),
        })),
      contract: { weeklyMinutesMin, weeklyMinutesMax, startsOn: loadedOn },
      absentOn: scenario.absences
        .filter(isSameEmployee)
        .map(({ weekday }) => dateOf(weekday, weekStartsOn)),
    };
  });
}

function importedNeeds(
  { needs }: DemoScenarioImportV1,
  weekStartsOn: Temporal.PlainDate,
): DemoNeed[] {
  const datedNeeds: DemoNeed[] = [];
  for (const { shiftTemplate, position, requiredCounts } of needs) {
    for (const weekday of WEEKDAYS) {
      const requiredCount = requiredCounts[weekday];
      if (requiredCount > 0) {
        datedNeeds.push({
          date: dateOf(weekday, weekStartsOn),
          shift: comparableName(shiftTemplate),
          position: comparableName(position),
          requiredCount,
        });
      }
    }
  }
  return datedNeeds;
}

function dateOf(weekday: Weekday, weekStartsOn: Temporal.PlainDate): Temporal.PlainDate {
  return weekStartsOn.add({ days: WEEKDAYS.indexOf(weekday) });
}
