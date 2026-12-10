import { Injectable } from '@nestjs/common';
import { GetWeeklyCoverage } from '@trame/api/demand/application';
import { GetShiftTemplateDurations } from '@trame/api/organization/application';
import { GetLatestWeekSchedule } from '@trame/api/scheduling/application';
import type { ScheduleGeneration } from '@trame/api/scheduling/domain';
import type { PlanningReferenceSource, ReferencePlanning } from '@trame/api/staff/application';
import type { InstantInterval, WorkedShift } from '@trame/api/staff/domain';
import type { SchedulingProblemV1 } from '@trame/shared/contracts';

type ProblemShift = SchedulingProblemV1['shifts'][number];

/**
 * Répond au contexte `staff` par les use cases publics de `scheduling`, `organization` et
 * `demand` : le planning qui sert de référence à une absence (US-033), et les jours d'activité de
 * la semaine pour la convention des parts égales.
 */
@Injectable()
export class PlanningReferenceAdapter implements PlanningReferenceSource {
  constructor(
    private readonly getLatestWeekSchedule: GetLatestWeekSchedule,
    private readonly getShiftTemplateDurations: GetShiftTemplateDurations,
    private readonly getWeeklyCoverage: GetWeeklyCoverage,
  ) {}

  async latestPlanningOf(
    organizationId: string,
    siteId: string,
    weekStartsOn: Temporal.PlainDate,
    employeeId: string,
  ): Promise<ReferencePlanning | undefined> {
    const generation = await this.getLatestWeekSchedule.execute({
      organizationId,
      siteId,
      weekStartsOn,
    });
    if (generation === undefined) {
      return undefined;
    }
    const workedShifts: WorkedShift[] = [];
    for (const shift of shiftsHeldBy(generation, employeeId)) {
      workedShifts.push(await this.workedShiftOf(organizationId, siteId, shift));
    }
    return { generationId: generation.id, workedShifts };
  }

  async activityDaysOf(
    organizationId: string,
    siteId: string,
    weekStartsOn: Temporal.PlainDate,
  ): Promise<Temporal.PlainDate[]> {
    const coverage = await this.getWeeklyCoverage.execute({ organizationId, siteId, weekStartsOn });
    const days = new Map<string, Temporal.PlainDate>();
    for (const need of coverage?.needs ?? []) {
      days.set(need.date.toString(), need.date);
    }
    return [...days.values()].sort(Temporal.PlainDate.compare);
  }

  /**
   * Le shift tel que le planning l'a calculé, pause comprise : le créneau type a pu changer depuis
   * (US-094). Une génération plus ancienne n'a pas gardé sa pause : on la reprend du créneau
   * type actuel, réduite à la partie qui tombe dans le shift.
   */
  private async workedShiftOf(
    organizationId: string,
    siteId: string,
    shift: ProblemShift,
  ): Promise<WorkedShift> {
    const period: InstantInterval = {
      start: Temporal.Instant.from(shift.startsAt),
      end: Temporal.Instant.from(shift.endsAt),
    };
    let breaks: InstantInterval[];
    if (shift.breaks === undefined) {
      breaks = await this.currentBreaksWithin(organizationId, siteId, shift, period);
    } else {
      breaks = shift.breaks.map((shiftBreak) => ({
        start: Temporal.Instant.from(shiftBreak.startsAt),
        end: Temporal.Instant.from(shiftBreak.endsAt),
      }));
    }
    return { startsAt: period.start, endsAt: period.end, breaks };
  }

  private async currentBreaksWithin(
    organizationId: string,
    siteId: string,
    shift: ProblemShift,
    period: InstantInterval,
  ): Promise<InstantInterval[]> {
    const durations = await this.getShiftTemplateDurations.execute({
      organizationId,
      siteId,
      shiftTemplateId: shift.shiftTemplateId,
      date: Temporal.PlainDate.from(shift.date),
    });
    const start = latestOf(durations.breakStartsAt, period.start);
    const end = earliestOf(durations.breakEndsAt, period.end);
    if (Temporal.Instant.compare(start, end) >= 0) {
      return [];
    }
    return [{ start, end }];
  }
}

/** Shifts que le salarié tient dans le planning de la génération, par ordre de début. */
function shiftsHeldBy(generation: ScheduleGeneration, employeeId: string): ProblemShift[] {
  const schedule = generation.outcome?.result.schedule;
  if (schedule === undefined || schedule === null) {
    return [];
  }
  const heldShiftIds = new Set<string>();
  for (const assignment of schedule.assignments) {
    if (assignment.employeeId === employeeId) {
      heldShiftIds.add(assignment.shiftId);
    }
  }
  return generation.problem.shifts.filter((shift) => heldShiftIds.has(shift.id));
}

function latestOf(first: Temporal.Instant, second: Temporal.Instant): Temporal.Instant {
  return Temporal.Instant.compare(first, second) >= 0 ? first : second;
}

function earliestOf(first: Temporal.Instant, second: Temporal.Instant): Temporal.Instant {
  return Temporal.Instant.compare(first, second) <= 0 ? first : second;
}
