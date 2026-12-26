import type { SchedulingProblemV1 } from '@trame/shared/contracts/scheduling';
import { absencesOn, weeklyHours } from './absence-view';
import { durationLabel } from './calendar';
import type { DisplayedDay } from './day-headers';
import { hoursBand, type HoursBand } from './hours-band';
import type { PlannedShift, PlanningFacts } from './planning-facts';
import { qualificationLabels, type QualificationLabel } from './qualification-view';
import { mainPositionOf } from './team-groups';

type ProblemEmployee = SchedulingProblemV1['employees'][number];

/** Une affectation dans la case d'un salarié. */
export interface TeamCell {
  shiftId: string;
  shiftLabel: string;
  tone: number;
  /** `06 h–13 h 20` : lu par les lecteurs d'écran et dans le détail. */
  hours: string;
  /** `06–13:20` : la forme visible dans la grille, avec l'heure réelle de fin. */
  compactHours: string;
  positionName: string;
  /** `RÉC` quand le salarié tient un autre poste que celui de son groupe. */
  roleTag: string | undefined;
  /** Ce que la case annonce quand on l'inspecte. */
  detail: string;
  effectiveMinutes: number;
}

export interface TeamRow {
  employeeId: string;
  name: string;
  /** Le poste occupé le plus souvent, qui range le salarié ; `undefined` sans affectation. */
  groupPositionId: string | undefined;
  groupPositionName: string | undefined;
  /** Postes tenus dans la semaine, dans l'ordre des postes du site. */
  positionsLabel: string;
  /** Habilitations de l'instantané, jugées dans la semaine affichée. */
  qualifications: QualificationLabel[];
  /** Toutes les habilitations en une ligne : le texte entier d'une ligne tronquée. */
  qualificationsText: string;
  /** Les affectations de chaque jour de la semaine, dans l'ordre de la grille. */
  cells: TeamCell[][];
  /** Les absences de chaque jour, lues dans l'instantané : `Absence 06 h–10 h`. */
  absences: string[][];
  /** Les sept jours de la semaine, pour la fiche du salarié. */
  week: EmployeeDay[];
  plannedLabel: string;
  /** `7 h d’absence · minimum restant 21 h`, ou `undefined` sans absence valorisée. */
  absenceLabel: string | undefined;
  contractLabel: string;
  band: HoursBand;
  /** `7 h à compléter` après un ajustement ; `undefined` si le moteur n'a rien relevé. */
  toCompleteLabel: string | undefined;
}

/** Un jour de la fiche du salarié et ses affectations. */
export interface EmployeeDay {
  date: string;
  dayLabel: string;
  cells: TeamCell[];
  absences: string[];
  /** `Non planifié`, ou `Aucun besoin planifié` pour un jour sans besoin. */
  note: string;
}

const ROLE_TAG_LENGTH = 3;

/** Une ligne par salarié du calcul, rangée par poste occupé le plus souvent, puis par nom. */
export function teamRows(
  employees: ProblemEmployee[],
  facts: PlanningFacts,
  days: readonly DisplayedDay[],
  toComplete: ReadonlyMap<string, string>,
): TeamRow[] {
  const rows = employees.map((employee) => ({
    ...teamRow(employee, facts, days),
    toCompleteLabel: toComplete.get(employee.id),
  }));
  return rows.sort((left, right) => compareRows(left, right, facts));
}

function teamRow(
  employee: ProblemEmployee,
  facts: PlanningFacts,
  days: readonly DisplayedDay[],
): Omit<TeamRow, 'toCompleteLabel'> {
  const name = facts.nameOf(employee.id);
  const worked = facts.shifts.filter((planned) => planned.employeeIds.includes(employee.id));
  // Un ajustement ne change pas un salarié de groupe : sa ligne resterait introuvable (US-072).
  const calculated = facts.shifts.filter((planned) =>
    planned.calculatedEmployeeIds.includes(employee.id),
  );
  const groupPositionId = mainPositionOf(calculated, facts.positionOrder);
  const cellsByDate = new Map<string, TeamCell[]>();
  let plannedMinutes = 0;
  for (const planned of worked) {
    const cells = cellsByDate.get(planned.day.date) ?? [];
    cells.push(teamCell(planned, name, groupPositionId));
    cellsByDate.set(planned.day.date, cells);
    plannedMinutes += planned.shift.effectiveMinutes;
  }
  const cellsOn = (day: DisplayedDay) => cellsByDate.get(day.date) ?? [];
  const absencesOnDay = (day: DisplayedDay) =>
    absencesOn(employee.unavailabilities, day.date, facts.timeZone);
  const positionNames = positionsHeld(worked, facts);
  const qualifications = qualificationLabels(
    inCatalogOrder(employee.qualifications, facts),
    facts.skillNameOf,
    facts.weekStartsOn,
  );
  return {
    employeeId: employee.id,
    name,
    groupPositionId,
    groupPositionName: calculated.find((planned) => planned.shift.positionId === groupPositionId)
      ?.positionName,
    positionsLabel: positionNames.length === 0 ? 'Non planifié' : positionNames.join(' · '),
    qualifications,
    qualificationsText: qualifications.map((qualification) => qualification.label).join(' · '),
    cells: days.map(cellsOn),
    absences: days.map(absencesOnDay),
    week: days.map((day) => employeeDay(day, cellsOn(day), absencesOnDay(day))),
    ...weeklyHours(employee.contract, plannedMinutes),
    band: hoursBand(employee.contract, plannedMinutes, facts.weeklyScaleMinutes),
  };
}

function employeeDay(day: DisplayedDay, cells: TeamCell[], absences: string[]): EmployeeDay {
  return {
    date: day.date,
    dayLabel: `${day.name} ${day.dayOfMonth}`,
    cells,
    absences,
    note: day.hasNeeds ? 'Non planifié' : 'Aucun besoin planifié',
  };
}

function teamCell(
  planned: PlannedShift,
  name: string,
  groupPositionId: string | undefined,
): TeamCell {
  const effectiveHours = durationLabel(planned.shift.effectiveMinutes);
  const dayLabel = `${planned.day.name} ${planned.day.dayOfMonth}`;
  const isOtherPosition = planned.shift.positionId !== groupPositionId;
  return {
    shiftId: planned.shift.id,
    shiftLabel: planned.kind.label,
    tone: planned.kind.tone,
    hours: planned.kind.hours,
    compactHours: planned.kind.compactHours,
    positionName: planned.positionName,
    roleTag: isOtherPosition ? roleTagOf(planned.positionName) : undefined,
    detail: `${name} · ${planned.positionName} · ${dayLabel} · ${planned.kind.hours} · ${effectiveHours} de travail effectif`,
    effectiveMinutes: planned.shift.effectiveMinutes,
  };
}

/** Dans l'ordre du catalogue, pour que deux salariés listent leurs habilitations pareil. */
function inCatalogOrder(
  qualifications: ProblemEmployee['qualifications'],
  facts: PlanningFacts,
): ProblemEmployee['qualifications'] {
  const rank = (skillId: string) => facts.skillOrder.get(skillId) ?? Number.MAX_SAFE_INTEGER;
  return [...qualifications].sort((left, right) => rank(left.skillId) - rank(right.skillId));
}

/** `Réceptionnaire` → `RÉC` ; le nom complet reste dans le libellé accessible de la case. */
function roleTagOf(positionName: string): string {
  return positionName.slice(0, ROLE_TAG_LENGTH).toLocaleUpperCase('fr');
}

function positionsHeld(worked: PlannedShift[], facts: PlanningFacts): string[] {
  const positions = new Map<string, string>();
  for (const planned of worked) positions.set(planned.shift.positionId, planned.positionName);
  const order = (positionId: string) =>
    facts.positionOrder.get(positionId) ?? Number.MAX_SAFE_INTEGER;
  return [...positions.entries()]
    .sort(([left], [right]) => order(left) - order(right))
    .map(([, positionName]) => positionName);
}

/** Par poste de groupe dans l'ordre du site, puis par nom ; sans affectation à la fin. */
function compareRows(left: TeamRow, right: TeamRow, facts: PlanningFacts): number {
  const rank = (row: TeamRow) =>
    row.groupPositionId === undefined
      ? Number.MAX_SAFE_INTEGER
      : (facts.positionOrder.get(row.groupPositionId) ?? Number.MAX_SAFE_INTEGER);
  const byGroup = rank(left) - rank(right);
  if (byGroup !== 0) return byGroup;
  return left.name.localeCompare(right.name, 'fr');
}
