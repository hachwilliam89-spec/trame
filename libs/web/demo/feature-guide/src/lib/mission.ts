import type { ScheduleGenerationV1 } from '@trame/shared/contracts/scheduling';
import {
  type AbsencePeriod,
  type ComparedGenerations,
  nextDay,
  overlaps,
  type PlanningCatalog,
  siteInstant,
} from '@trame/web/scheduling/data-access';

/** Le salarié qui ne pourra pas venir, et le jour de son absence. */
export interface Mission {
  employeeId: string;
  day: string;
}

/** Des places vides sur un créneau d'un jour, tous postes confondus. */
export interface EmptyPlaces {
  date: string;
  shiftLabel: string;
  count: number;
}

export interface Replacement {
  firstName: string;
  shiftLabel: string;
  /** Vrai s'il travaillait déjà ce jour-là, sur un autre créneau. */
  isMove: boolean;
}

export interface MissionResult {
  emptyForkliftPlaces: number;
  replacements: Replacement[];
}

/** Le poste du scénario de démonstration qui demande un permis (`demo-warehouse.ts`, API). */
const FORKLIFT_POSITION = 'Cariste';

/** Le premier cariste du mardi matin. Il change d'un calcul à l'autre : on le lit à l'écran. */
export function findMission(
  plan: ScheduleGenerationV1,
  catalog: PlanningCatalog,
): Mission | undefined {
  const tuesday = nextDay(plan.weekStartsOn);
  const morning = forkliftShifts(plan, catalog, tuesday).at(0);
  if (morning === undefined) return undefined;
  const assigned = employeesOf(plan, morning.id);
  const absent = plan.problem.employees.find(({ id }) => assigned.has(id));
  return absent === undefined ? undefined : { employeeId: absent.id, day: tuesday };
}

/** Vrai si cette absence couvre une partie du jour de la mission. */
export function coversMission(period: AbsencePeriod, mission: Mission, timeZone: string): boolean {
  if (period.employeeId !== mission.employeeId) return false;
  return overlaps(period, {
    startsAt: siteInstant(mission.day, '00:00', timeZone),
    endsAt: siteInstant(nextDay(mission.day), '00:00', timeZone),
  });
}

/** Vrai si ce planning a été calculé en connaissant l'absence. */
export function hasAbsence(plan: ScheduleGenerationV1, mission: Mission): boolean {
  const { employees, timeZone } = plan.problem;
  const employee = employees.find(({ id }) => id === mission.employeeId);
  const periods = employee?.unavailabilities ?? [];
  return periods.some((period) =>
    coversMission({ ...period, employeeId: mission.employeeId }, mission, timeZone),
  );
}

/** Les places vides de la semaine, dans l'ordre des créneaux. */
export function emptyPlaces(plan: ScheduleGenerationV1, catalog: PlanningCatalog): EmptyPlaces[] {
  const places: EmptyPlaces[] = [];
  for (const shift of plan.problem.shifts) {
    const count = missingOn(plan, shift.id);
    if (count === 0) continue;
    places.push({ date: shift.date, shiftLabel: shiftLabelOf(shift, catalog), count });
  }
  return places;
}

/** Ce que le nouveau calcul a trouvé pour les caristes, le jour de l'absence. */
export function missionResult(
  { before, after }: ComparedGenerations,
  catalog: PlanningCatalog,
  mission: Mission,
): MissionResult {
  const shifts = forkliftShifts(after, catalog, mission.day);
  const workingBefore = employeesOfDay(before, mission.day);
  const replacements: Replacement[] = [];
  let emptyForkliftPlaces = 0;
  for (const shift of shifts) {
    emptyForkliftPlaces += missingOn(after, shift.id);
    const holdersBefore = employeesOf(before, shift.id);
    for (const employeeId of employeesOf(after, shift.id)) {
      if (holdersBefore.has(employeeId)) continue;
      const employee = catalog.employees.find(({ id }) => id === employeeId);
      replacements.push({
        firstName: employee?.firstName ?? 'Un collègue',
        shiftLabel: shiftLabelOf(shift, catalog),
        isMove: workingBefore.has(employeeId),
      });
    }
  }
  return { emptyForkliftPlaces, replacements };
}

type Shift = ScheduleGenerationV1['problem']['shifts'][number];

/** Les créneaux de cariste d'un jour, du premier au dernier. */
function forkliftShifts(
  plan: ScheduleGenerationV1,
  catalog: PlanningCatalog,
  date: string,
): Shift[] {
  const position = catalog.positions.find(({ name }) => name === FORKLIFT_POSITION);
  return plan.problem.shifts
    .filter((shift) => shift.date === date && shift.positionId === position?.id)
    .sort((left, right) => Date.parse(left.startsAt) - Date.parse(right.startsAt));
}

function employeesOf(plan: ScheduleGenerationV1, shiftId: string): Set<string> {
  const assignments = plan.outcome?.result.schedule?.assignments ?? [];
  const ofShift = assignments.filter((assignment) => assignment.shiftId === shiftId);
  return new Set(ofShift.map(({ employeeId }) => employeeId));
}

function employeesOfDay(plan: ScheduleGenerationV1, date: string): Set<string> {
  const working = new Set<string>();
  for (const shift of plan.problem.shifts) {
    if (shift.date !== date) continue;
    for (const employeeId of employeesOf(plan, shift.id)) working.add(employeeId);
  }
  return working;
}

function missingOn(plan: ScheduleGenerationV1, shiftId: string): number {
  const shortfalls = plan.outcome?.result.schedule?.shortfalls ?? [];
  const shortfall = shortfalls.find((candidate) => candidate.shiftId === shiftId);
  return shortfall === undefined ? 0 : shortfall.requiredCount - shortfall.assignedCount;
}

function shiftLabelOf(shift: Shift, catalog: PlanningCatalog): string {
  return catalog.shiftTemplates.find(({ id }) => id === shift.shiftTemplateId)?.label ?? '';
}
