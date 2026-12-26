import type {
  ScheduleDraftV1,
  ScheduleGenerationV1,
  SchedulingProblemV1,
} from '@trame/shared/contracts/scheduling';
import type { PlanningCatalog } from '@trame/web/scheduling/data-access';
import type { SnapshotContract } from './absence-view';
import {
  compactTimeLabel,
  localMinutesOfDay,
  localTimeLabel,
  weekDays,
  type WeekDay,
} from './calendar';

type ProblemShift = SchedulingProblemV1['shifts'][number];

/** Un créneau type tel que le calcul l'a vu : horaires lus dans l'instantané, libellé du site. */
export interface ShiftKind {
  shiftTemplateId: string;
  label: string;
  /** Initiales du libellé, en tête des jours : `M`, `AM`. Pas un identifiant. */
  code: string;
  /** `06 h–13 h 20`, à l'heure locale du site. */
  hours: string;
  /** `06–13:20` : la forme de la grille, qui garde l'heure réelle de fin. */
  compactHours: string;
  /** Couleur de la légende, dans l'ordre des créneaux de la journée (1 : matin, 2 : après-midi). */
  tone: number;
}

/** Un shift du calcul, relié à son jour, à son créneau et aux salariés affectés. */
export interface PlannedShift {
  shift: ProblemShift;
  day: WeekDay;
  kind: ShiftKind;
  /**
   * `06 h–13 h 20` : les horaires de ce shift, ce jour-là, à l'heure locale du site. Un changement
   * d'heure peut les écarter de ceux du créneau type, lus sur sa première occurrence.
   */
  hours: string;
  positionName: string;
  /** Les salariés affichés sur ce créneau : ceux du calcul, ajustements à la main compris. */
  employeeIds: string[];
  /** Les salariés que le calcul avait affectés. */
  calculatedEmployeeIds: string[];
}

/** Index du calcul et du catalogue, construits une fois pour toutes les vues. */
export interface PlanningFacts {
  /** Fuseau du site, tel que le calcul l'a reçu. */
  timeZone: string;
  weekStartsOn: string;
  days: WeekDay[];
  /** Les salariés du calcul, dans son ordre. */
  employeeIds: string[];
  shiftKinds: ShiftKind[];
  /** Dans l'ordre des jours, des créneaux de la journée, puis des postes du site. */
  shifts: PlannedShift[];
  positionOrder: Map<string, number>;
  /** Ordre des compétences au catalogue : les habilitations d'un salarié s'y rangent. */
  skillOrder: Map<string, number>;
  /** Échelle commune des bandes d'heures : le maximum hebdomadaire des règles du calcul. */
  weeklyScaleMinutes: number;
  nameOf(employeeId: string): string;
  contractOf(employeeId: string): SnapshotContract | undefined;
  /** Le nom complet de la compétence au catalogue. */
  skillNameOf(skillId: string): string;
}

const MAX_TONE = 3;
const UNKNOWN_EMPLOYEE = 'Salarié retiré du site';
const UNKNOWN_SKILL = 'Habilitation inconnue';
/** Sans règle de durée hebdomadaire dans le calcul : la valeur par défaut du cadrage (§6). */
const DEFAULT_WEEKLY_MAXIMUM_MINUTES = 48 * 60;

/** Avec un brouillon, les affectations sont celles du planning ajusté à la main (US-072). */
export function planningFacts(
  generation: ScheduleGenerationV1,
  catalog: PlanningCatalog,
  draft?: ScheduleDraftV1,
): PlanningFacts {
  const problem = generation.problem;
  const days = weekDays(problem.weekStartsOn);
  const shiftKinds = shiftKindsOf(problem, catalog);
  const positionOrder = new Map(catalog.positions.map((position, index) => [position.id, index]));
  const names = new Map(
    catalog.employees.map((employee) => [
      employee.id,
      `${employee.firstName} ${employee.lastName}`,
    ]),
  );
  const skillNames = new Map(catalog.skills.map((skill) => [skill.id, skill.name]));
  return {
    timeZone: problem.timeZone,
    weekStartsOn: problem.weekStartsOn,
    days,
    employeeIds: problem.employees.map((employee) => employee.id),
    shiftKinds,
    shifts: plannedShifts(generation, catalog, { days, shiftKinds, positionOrder, draft }),
    positionOrder,
    skillOrder: new Map(catalog.skills.map((skill, index) => [skill.id, index])),
    weeklyScaleMinutes: weeklyMaximumOf(problem),
    contractOf: (employeeId) =>
      problem.employees.find((employee) => employee.id === employeeId)?.contract,
    nameOf: (employeeId) => names.get(employeeId) ?? UNKNOWN_EMPLOYEE,
    skillNameOf: (skillId) => skillNames.get(skillId) ?? UNKNOWN_SKILL,
  };
}

/** Le plafond hebdomadaire que le moteur a appliqué à cette génération. */
function weeklyMaximumOf(problem: SchedulingProblemV1): number {
  for (const rule of problem.rules) {
    if (rule.id === 'DUREE_HEBDOMADAIRE_MAX') return rule.maximumMinutes;
  }
  return DEFAULT_WEEKLY_MAXIMUM_MINUTES;
}

/** `Matin` → `M`, `Après-midi` → `AM`. */
function initialsOf(label: string): string {
  const words = label.split(/[\s-]+/u).filter((word) => word.length > 0);
  return words.map((word) => word.charAt(0).toLocaleUpperCase('fr')).join('');
}

/** La semaine à remplir : ses jours, ses créneaux, ses postes et le brouillon affiché. */
interface ShownWeek {
  days: WeekDay[];
  shiftKinds: ShiftKind[];
  positionOrder: Map<string, number>;
  draft: ScheduleDraftV1 | undefined;
}

/** Un créneau par modèle, ordonné par son heure de début locale. */
function shiftKindsOf(problem: SchedulingProblemV1, catalog: PlanningCatalog): ShiftKind[] {
  const firstShiftOfTemplate = new Map<string, ProblemShift>();
  for (const shift of problem.shifts) {
    if (!firstShiftOfTemplate.has(shift.shiftTemplateId)) {
      firstShiftOfTemplate.set(shift.shiftTemplateId, shift);
    }
  }
  const labels = new Map(catalog.shiftTemplates.map((template) => [template.id, template.label]));
  const startOf = (shift: ProblemShift) => localMinutesOfDay(shift.startsAt, problem.timeZone);
  const ordered = [...firstShiftOfTemplate.values()].sort(
    (left, right) => startOf(left) - startOf(right),
  );
  const zone = problem.timeZone;
  return ordered.map((shift, index) => {
    const label = labels.get(shift.shiftTemplateId) ?? 'Créneau';
    return {
      shiftTemplateId: shift.shiftTemplateId,
      label,
      code: initialsOf(label),
      hours: hoursOf(shift, zone),
      compactHours: `${compactTimeLabel(shift.startsAt, zone)}–${compactTimeLabel(shift.endsAt, zone)}`,
      tone: Math.min(index + 1, MAX_TONE),
    };
  });
}

function plannedShifts(
  generation: ScheduleGenerationV1,
  catalog: PlanningCatalog,
  week: ShownWeek,
): PlannedShift[] {
  const { days, shiftKinds, positionOrder } = week;
  const calculated = generation.outcome?.result.schedule ?? undefined;
  const calculatedByShift = assigneesByShift(calculated);
  const employeesByShift = assigneesByShift(week.draft?.schedule ?? calculated);
  const positionNames = new Map(catalog.positions.map((position) => [position.id, position.name]));
  const planned: PlannedShift[] = [];
  for (const shift of generation.problem.shifts) {
    const day = days.find((candidate) => candidate.date === shift.date);
    const kind = shiftKinds.find(
      (candidate) => candidate.shiftTemplateId === shift.shiftTemplateId,
    );
    if (day === undefined || kind === undefined) continue;
    planned.push({
      shift,
      day,
      kind,
      hours: hoursOf(shift, generation.problem.timeZone),
      positionName: positionNames.get(shift.positionId) ?? 'Poste',
      employeeIds: assigneesOf(shift, employeesByShift),
      calculatedEmployeeIds: assigneesOf(shift, calculatedByShift),
    });
  }
  return planned.sort((left, right) => compareShifts(left, right, shiftKinds, positionOrder));
}

function assigneesOf(shift: ProblemShift, employeesByShift: Map<string, string[]>): string[] {
  return employeesByShift.get(shift.id) ?? [];
}

function hoursOf(shift: ProblemShift, timeZone: string): string {
  return `${localTimeLabel(shift.startsAt, timeZone)}–${localTimeLabel(shift.endsAt, timeZone)}`;
}

function assigneesByShift(
  schedule: ScheduleDraftV1['schedule'] | undefined,
): Map<string, string[]> {
  const employeesByShift = new Map<string, string[]>();
  for (const assignment of schedule?.assignments ?? []) {
    const assigned = employeesByShift.get(assignment.shiftId) ?? [];
    assigned.push(assignment.employeeId);
    employeesByShift.set(assignment.shiftId, assigned);
  }
  return employeesByShift;
}

function compareShifts(
  left: PlannedShift,
  right: PlannedShift,
  shiftKinds: ShiftKind[],
  positionOrder: Map<string, number>,
): number {
  if (left.day.date !== right.day.date) return left.day.date < right.day.date ? -1 : 1;
  const byKind = shiftKinds.indexOf(left.kind) - shiftKinds.indexOf(right.kind);
  if (byKind !== 0) return byKind;
  return (
    (positionOrder.get(left.shift.positionId) ?? 0) -
    (positionOrder.get(right.shift.positionId) ?? 0)
  );
}
