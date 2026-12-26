import type { InvalidParam } from '@trame/platform/problem-details';
import type { DemoScenarioImportV1 } from '@trame/shared/contracts';
import { closestName } from './closest-name';
import { comparableName, comparableNames, comparablePair } from './comparable-name';
import { findShiftHoursErrors } from './check-shift-hours';

/** Une ligne du fichier : sa clé comparable, et l'endroit où signaler un doublon. */
interface ImportedRow {
  key: string;
  pointer: string;
}

/** Une ligne qui en désigne une autre par son nom ou son repère. */
interface ImportedReference {
  name: string;
  pointer: string;
}

/**
 * Tout ce que le contrat ne peut pas vérifier seul : doublons, références inconnues, heures et
 * volumes incohérents. Rend toutes les erreurs ensemble, pour corriger le fichier en une fois.
 * Aucune règle de planning ici : seul le moteur dit si un planning est possible (règle 5).
 */
export function findImportErrors(scenario: DemoScenarioImportV1): InvalidParam[] {
  return [
    ...findDuplicates(scenario),
    ...findUnknownReferences(scenario),
    ...scenario.shiftTemplates.flatMap(findShiftHoursErrors),
    ...findVolumeErrors(scenario),
    ...findMissingNeeds(scenario),
  ];
}

export function countRequiredPlaces({ needs }: DemoScenarioImportV1): number {
  let requiredPlaces = 0;
  for (const need of needs) {
    for (const requiredCount of Object.values(need.requiredCounts)) {
      requiredPlaces += requiredCount;
    }
  }
  return requiredPlaces;
}

function findDuplicates(scenario: DemoScenarioImportV1): InvalidParam[] {
  const requiredSkills = scenario.positions.map(({ requiredSkills }, positionIndex) =>
    requiredSkills.map((skill, skillIndex) => ({
      key: comparableName(skill),
      pointer: `#/positions/${String(positionIndex)}/requiredSkills/${String(skillIndex)}`,
    })),
  );
  return [...identifiedTables(scenario), ...requiredSkills].flatMap(duplicatesIn);
}

/** Les lignes de chaque feuille, avec ce qui doit les rendre uniques. */
function identifiedTables(scenario: DemoScenarioImportV1): ImportedRow[][] {
  return [
    scenario.positions.map(({ name }, index) => ({
      key: comparableName(name),
      pointer: `#/positions/${String(index)}/name`,
    })),
    scenario.shiftTemplates.map(({ label }, index) => ({
      key: comparableName(label),
      pointer: `#/shiftTemplates/${String(index)}/label`,
    })),
    scenario.employees.map(({ code }, index) => ({
      key: comparableName(code),
      pointer: `#/employees/${String(index)}/code`,
    })),
    scenario.qualifications.map(({ employeeCode, skill }, index) => ({
      key: comparablePair(employeeCode, skill),
      pointer: `#/qualifications/${String(index)}/skill`,
    })),
    scenario.needs.map(({ shiftTemplate, position }, index) => ({
      key: comparablePair(shiftTemplate, position),
      pointer: `#/needs/${String(index)}/position`,
    })),
    scenario.absences.map(({ employeeCode, weekday }, index) => ({
      key: comparablePair(employeeCode, weekday),
      pointer: `#/absences/${String(index)}/weekday`,
    })),
  ];
}

function duplicatesIn(rows: readonly ImportedRow[]): InvalidParam[] {
  const seenKeys = new Set<string>();
  const errors: InvalidParam[] = [];
  for (const { key, pointer } of rows) {
    if (seenKeys.has(key)) {
      errors.push({
        pointer,
        detail: 'Cette ligne existe déjà : gardez-en une seule.',
        code: 'duplicate',
      });
    }
    seenKeys.add(key);
  }
  return errors;
}

function findUnknownReferences(scenario: DemoScenarioImportV1): InvalidParam[] {
  const employeeCodes = comparableNames(scenario.employees.map(({ code }) => code));
  const shiftTemplateLabels = comparableNames(scenario.shiftTemplates.map(({ label }) => label));

  return [
    ...unknownIn(employeeCodes, employeeReferencesOf(scenario), 'n’existe pas dans l’équipe'),
    ...unknownIn(
      shiftTemplateLabels,
      scenario.needs.map(({ shiftTemplate }, index) => ({
        name: shiftTemplate,
        pointer: `#/needs/${String(index)}/shiftTemplate`,
      })),
      'n’existe pas dans les créneaux',
    ),
    ...findUnknownPositions(scenario),
  ];
}

/** Les noms de postes sont libres : un inconnu est une faute de frappe, ou un poste à ajouter. */
function findUnknownPositions({ needs, positions }: DemoScenarioImportV1): InvalidParam[] {
  const positionNames = positions.map(({ name }) => name);
  const knownNames = comparableNames(positionNames);
  const errors: InvalidParam[] = [];
  for (const [index, { position }] of needs.entries()) {
    if (!knownNames.has(comparableName(position))) {
      errors.push({
        pointer: `#/needs/${String(index)}/position`,
        detail: `« ${position.trim()} » n’est pas dans votre liste de postes. ${unknownPositionAdvice(position, positionNames)}`,
        code: 'unknown_reference',
      });
    }
  }
  return errors;
}

function unknownPositionAdvice(position: string, positionNames: readonly string[]): string {
  const suggestion = closestName(position, positionNames);
  if (suggestion === undefined) {
    return 'Ajoutez ce poste à la feuille Postes.';
  }
  return `Vouliez-vous dire « ${suggestion} » ? Sinon, ajoutez ce poste à la feuille Postes.`;
}

function employeeReferencesOf(scenario: DemoScenarioImportV1): ImportedReference[] {
  return [
    ...scenario.qualifications.map(({ employeeCode }, index) => ({
      name: employeeCode,
      pointer: `#/qualifications/${String(index)}/employeeCode`,
    })),
    ...scenario.absences.map(({ employeeCode }, index) => ({
      name: employeeCode,
      pointer: `#/absences/${String(index)}/employeeCode`,
    })),
  ];
}

function unknownIn(
  knownNames: ReadonlySet<string>,
  references: readonly ImportedReference[],
  explanation: string,
): InvalidParam[] {
  return references
    .filter(({ name }) => !knownNames.has(comparableName(name)))
    .map(({ name, pointer }) => ({
      pointer,
      detail: `« ${name.trim()} » ${explanation}.`,
      code: 'unknown_reference',
    }));
}

function findVolumeErrors({ employees }: DemoScenarioImportV1): InvalidParam[] {
  const errors: InvalidParam[] = [];
  for (const [index, employee] of employees.entries()) {
    if (employee.weeklyMinutesMin > employee.weeklyMinutesMax) {
      errors.push({
        pointer: `#/employees/${String(index)}/weeklyMinutesMin`,
        detail: 'Le minimum d’heures par semaine dépasse le maximum.',
        code: 'minimum_above_maximum',
      });
    }
  }
  return errors;
}

function findMissingNeeds(scenario: DemoScenarioImportV1): InvalidParam[] {
  if (countRequiredPlaces(scenario) > 0) {
    return [];
  }
  return [
    {
      pointer: '#/needs',
      detail: 'Il faut au moins un besoin dans la semaine.',
      code: 'no_need',
    },
  ];
}
