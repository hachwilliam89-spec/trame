import type { CurrentPlanningVersion } from '@trame/api/scheduling/application';
import type {
  CheckAssistantChangeRequestV1,
  ScheduleAdjustmentV1,
  ScheduleAssignmentV1,
} from '@trame/shared/contracts';
import type { DemoSession } from '../access/demo-sessions';
import { comparableName } from '../import/comparable-name';
import type { AssistantCatalog } from './assistant-catalog';
import { InvalidAssistantRequestError, resolveFilters } from './assistant-filters';
import { describeShift, shiftsMatching } from './planning-description';

type AskedAssignment = CheckAssistantChangeRequestV1['removed'][number];

const ONE_CHANGE_ONLY =
  'Un seul changement à la fois : affecter, retirer, donner, déplacer ou échanger un créneau.';

/** Traduit les repères et les noms d'un changement en identifiants du planning affiché. */
export class RequestedChangeReader {
  constructor(
    private readonly session: DemoSession,
    private readonly planning: CurrentPlanningVersion,
    private readonly catalog: AssistantCatalog,
  ) {}

  /** @throws InvalidAssistantRequestError avec ce qui est accepté. */
  read({ removed, added }: CheckAssistantChangeRequestV1): ScheduleAdjustmentV1 {
    const adjustment = {
      removed: removed.map((assignment) => this.assignmentOf(assignment)),
      added: added.map((assignment) => this.assignmentOf(assignment)),
    };
    if (!isOneChange(adjustment)) {
      throw new InvalidAssistantRequestError(ONE_CHANGE_ONLY);
    }
    return adjustment;
  }

  private assignmentOf(asked: AskedAssignment): ScheduleAssignmentV1 {
    const { employee, position, date } = asked;
    const filters = { employee, position, day: date };
    const { employeeId } = resolveFilters(filters, this.session, this.catalog);
    if (employeeId === undefined) {
      throw new Error('Un salarié demandé est toujours résolu.');
    }
    return { employeeId, shiftId: this.shiftIdOf(asked) };
  }

  private shiftIdOf({ date, shiftTemplate, position }: AskedAssignment): string {
    const shiftsOfDay = shiftsMatching(this.planning, { day: date, positionId: undefined }).map(
      (shift) => ({ id: shift.id, ...describeShift(shift, this.catalog) }),
    );
    const [found, another] = shiftsOfDay.filter(
      (shift) =>
        comparableName(shift.shiftTemplate) === comparableName(shiftTemplate) &&
        comparableName(shift.position) === comparableName(position),
    );
    if (found === undefined) {
      const accepted = shiftsOfDay
        .map((shift) => `« ${shift.shiftTemplate} », « ${shift.position} »`)
        .join(' ; ');
      throw new InvalidAssistantRequestError(
        `Aucun créneau de ce nom à ce poste le ${date}. Créneaux acceptés ce jour-là : ${accepted || 'aucun'}.`,
      );
    }
    // Juger l'un des deux au hasard donnerait un verdict sur un autre créneau que celui voulu.
    if (another !== undefined) {
      throw new InvalidAssistantRequestError(
        'Plusieurs créneaux portent ce nom à ce poste ce jour-là. Le visiteur doit les renommer dans TRame.',
      );
    }
    return found.id;
  }
}

/** Les gestes de « Ajuster à la main », et eux seuls : TRame sait les montrer en une phrase. */
function isOneChange({ removed, added }: ScheduleAdjustmentV1): boolean {
  if (removed.length === 2 && added.length === 2) {
    return isExchange(removed, added);
  }
  if (removed.length + added.length === 1) {
    return true;
  }
  const [left] = removed;
  const [taken] = added;
  if (removed.length !== 1 || left === undefined || taken === undefined || added.length !== 1) {
    return false;
  }
  return left.employeeId === taken.employeeId || left.shiftId === taken.shiftId;
}

function isExchange(
  [first, second]: readonly ScheduleAssignmentV1[],
  added: readonly ScheduleAssignmentV1[],
): boolean {
  if (first === undefined || second === undefined) {
    return false;
  }
  const expected = [
    { shiftId: first.shiftId, employeeId: second.employeeId },
    { shiftId: second.shiftId, employeeId: first.employeeId },
  ];
  return expected.every(({ shiftId, employeeId }) =>
    added.some((taken) => taken.shiftId === shiftId && taken.employeeId === employeeId),
  );
}
