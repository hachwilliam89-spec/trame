import type { CurrentPlanningVersion, GetCurrentPlanning } from '@trame/api/scheduling/application';
import type { AssistantCoverageV1, ReadAssistantCoverageRequestV1 } from '@trame/shared/contracts';
import type { DemoSession } from '../access/demo-sessions';
import type { AssistantCatalog, ReadAssistantCatalog } from './assistant-catalog';
import { resolveFilters } from './assistant-filters';
import {
  describeLatestCalculation,
  describeOrigin,
  describeShift,
  shiftsMatching,
} from './planning-description';

type Coverage = NonNullable<AssistantCoverageV1['coverage']>;
type ShiftCoverage = Coverage['shifts'][number];

/** Les places demandées, pourvues et manquantes du planning que voit le visiteur. */
export class ReadAssistantCoverage {
  constructor(
    private readonly getCurrentPlanning: GetCurrentPlanning,
    private readonly readCatalog: ReadAssistantCatalog,
  ) {}

  async execute(
    session: DemoSession,
    request: ReadAssistantCoverageRequestV1,
  ): Promise<AssistantCoverageV1> {
    const { missingOnly = false, ...askedFilters } = request;
    const catalog = await this.readCatalog.execute(session);
    const filters = resolveFilters(askedFilters, session, catalog);
    const current = await this.getCurrentPlanning.execute(session);
    const latestCalculation = describeLatestCalculation(current);
    const { planning, latestAttempt } = current;
    if (planning === undefined) {
      return { latestCalculation, coverage: null };
    }
    const shifts = shiftsMatching(planning, filters).map((shift) =>
      coverageOf(shift, planning, catalog),
    );
    return {
      latestCalculation,
      coverage: {
        ...describeOrigin(planning, latestAttempt),
        requiredPlaces: total(shifts, 'requiredPlaces'),
        filledPlaces: total(shifts, 'filledPlaces'),
        missingPlaces: total(shifts, 'missingPlaces'),
        shifts: missingOnly ? shifts.filter(({ missingPlaces }) => missingPlaces > 0) : shifts,
      },
    };
  }
}

function coverageOf(
  shift: CurrentPlanningVersion['generation']['problem']['shifts'][number],
  { adjusted }: CurrentPlanningVersion,
  catalog: AssistantCatalog,
): ShiftCoverage {
  const requiredPlaces = shift.requiredCount;
  // Seuls les créneaux incomplets figurent parmi les manques.
  const shortfall = adjusted.schedule.shortfalls.find(({ shiftId }) => shiftId === shift.id);
  const filledPlaces = shortfall?.assignedCount ?? requiredPlaces;
  return {
    ...describeShift(shift, catalog),
    requiredPlaces,
    filledPlaces,
    missingPlaces: requiredPlaces - filledPlaces,
  };
}

function total(
  shifts: readonly ShiftCoverage[],
  count: 'requiredPlaces' | 'filledPlaces' | 'missingPlaces',
): number {
  return shifts.reduce((sum, shift) => sum + shift[count], 0);
}
