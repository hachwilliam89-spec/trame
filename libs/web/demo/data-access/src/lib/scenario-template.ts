import type { DemoScenarioImportV1 } from '@trame/shared/contracts/demo';
import {
  type CellConversion,
  toExpiryDate,
  toLocalTime,
  toMinutesFromHours,
  toNumber,
  toRequiredCount,
  toSkills,
  toText,
  toWeekday,
} from './cell-conversions';

/** Une feuille du modèle remplit une liste du contrat. */
export type ScenarioTable = Exclude<keyof DemoScenarioImportV1, 'templateVersion'>;

/** Pour chaque élément du contrat, le numéro de sa ligne dans Excel. */
export type RowNumbers = Record<ScenarioTable, number[]>;

export interface TemplateColumn {
  header: string;
  /** Chemin de la donnée dans l'élément du contrat : `break/startTime`. */
  field: string;
  convert: CellConversion;
  /** La correction attendue, quand le contrat refuse la valeur sans message propre. */
  expectation: string;
}

export interface TemplateSheet {
  table: ScenarioTable;
  name: string;
  columns: readonly TemplateColumn[];
}

export const TEMPLATE_VERSION = 1;
export const README_SHEET = 'Lisez-moi';

const TIME = { convert: toLocalTime, expectation: 'Écrivez une heure, comme 06:00.' };
const WEEKLY_HOURS = {
  convert: toMinutesFromHours,
  expectation: 'Écrivez un nombre d’heures jusqu’à 168, comme 35 ou 35,5.',
};

/** Le modèle Excel, version 1. Les titres sont ceux de `assets/modele-trame-v1.xlsx`. */
export const TEMPLATE_SHEETS: readonly TemplateSheet[] = [
  {
    table: 'positions',
    name: 'Postes',
    columns: [
      nameColumn('Poste', 'name', 100),
      {
        header: 'Compétences exigées',
        field: 'requiredSkills',
        convert: toSkills,
        expectation:
          'Séparez les compétences par un point-virgule, 100 caractères au plus chacune.',
      },
    ],
  },
  {
    table: 'shiftTemplates',
    name: 'Créneaux',
    columns: [
      nameColumn('Créneau', 'label', 50),
      { header: 'Début', field: 'startTime', ...TIME },
      { header: 'Fin', field: 'endTime', ...TIME },
      { header: 'Début de la pause', field: 'break/startTime', ...TIME },
      {
        header: 'Durée de la pause (min)',
        field: 'break/durationMinutes',
        convert: toNumber,
        expectation: 'Écrivez un nombre entier de minutes, comme 20.',
      },
    ],
  },
  {
    table: 'employees',
    name: 'Équipe',
    columns: [
      employeeCodeColumn('code'),
      { header: 'Heures min par semaine', field: 'weeklyMinutesMin', ...WEEKLY_HOURS },
      { header: 'Heures max par semaine', field: 'weeklyMinutesMax', ...WEEKLY_HOURS },
    ],
  },
  {
    table: 'qualifications',
    name: 'Habilitations',
    columns: [
      employeeCodeColumn('employeeCode'),
      nameColumn('Compétence', 'skill', 100),
      {
        header: "Valable jusqu'au",
        field: 'expiresOn',
        convert: toExpiryDate,
        expectation: 'Écrivez une date, comme 30/06/2028. Laissez vide sans expiration.',
      },
    ],
  },
  {
    table: 'needs',
    name: 'Besoins',
    columns: [
      nameColumn('Créneau', 'shiftTemplate', 50),
      nameColumn('Poste', 'position', 100),
      requiredCountColumn('Lundi', 'monday'),
      requiredCountColumn('Mardi', 'tuesday'),
      requiredCountColumn('Mercredi', 'wednesday'),
      requiredCountColumn('Jeudi', 'thursday'),
      requiredCountColumn('Vendredi', 'friday'),
      requiredCountColumn('Samedi', 'saturday'),
      requiredCountColumn('Dimanche', 'sunday'),
    ],
  },
  {
    table: 'absences',
    name: 'Absences',
    columns: [
      employeeCodeColumn('employeeCode'),
      {
        header: 'Jour',
        field: 'weekday',
        convert: toWeekday,
        expectation: 'Écrivez un jour de la semaine, comme Mercredi.',
      },
    ],
  },
];

function nameColumn(header: string, field: string, maxLength: number): TemplateColumn {
  const expectation = `Écrivez un nom de ${String(maxLength)} caractères au plus.`;
  return { header, field, convert: toText, expectation };
}

function employeeCodeColumn(field: string): TemplateColumn {
  return {
    header: 'Repère',
    field,
    convert: toText,
    expectation: 'Écrivez un repère, comme S01. Aucun nom.',
  };
}

function requiredCountColumn(header: string, weekday: string): TemplateColumn {
  return {
    header,
    field: `requiredCounts/${weekday}`,
    convert: toRequiredCount,
    expectation: 'Écrivez un nombre entier de personnes, comme 2. Laissez vide sans besoin.',
  };
}
