import {
  AdjustmentCheckUnavailableError,
  AdjustmentRefusedError,
  InapplicableAdjustmentError,
  NoScheduleToAdjustError,
  ProposalNotFoundError,
  ProposalOutdatedError,
  ScenarioChangedError,
  ScheduleDraftChangedError,
  ScheduleGenerationNotFoundError,
  ScheduleSupersededError,
} from '@trame/api/scheduling/application';
import {
  NoAdjustmentToRedoError,
  NoAdjustmentToUndoError,
  TooManyAdjustmentsError,
} from '@trame/api/scheduling/domain';
import { ErrorMappingInterceptor } from '@trame/platform/problem-details';
import { problemTypes } from '@trame/shared/contracts';

/** Erreurs métier de la vérification et du brouillon des ajustements, en RFC 9457. */
export const adjustmentErrors = new ErrorMappingInterceptor([
  { error: ScheduleGenerationNotFoundError, status: 404 },
  { error: ProposalNotFoundError, status: 404 },
  { error: ProposalOutdatedError, status: 409, type: problemTypes.proposalOutdated },
  { error: InapplicableAdjustmentError, status: 409 },
  { error: NoAdjustmentToUndoError, status: 409 },
  { error: NoAdjustmentToRedoError, status: 409 },
  {
    error: ScheduleDraftChangedError,
    status: 409,
    type: problemTypes.scheduleDraftChanged,
    extensions: currentVersionOf,
  },
  { error: ScenarioChangedError, status: 409, type: problemTypes.scenarioChanged },
  { error: ScheduleSupersededError, status: 409, type: problemTypes.scheduleSuperseded },
  { error: NoScheduleToAdjustError, status: 422 },
  { error: TooManyAdjustmentsError, status: 422 },
  {
    error: AdjustmentRefusedError,
    status: 422,
    type: problemTypes.adjustmentRefused,
    extensions: checkOf,
  },
  {
    error: AdjustmentCheckUnavailableError,
    status: 503,
    type: problemTypes.adjustmentCheckUnavailable,
  },
]);

function currentVersionOf(error: Error): Record<string, unknown> {
  return error instanceof ScheduleDraftChangedError ? { currentVersion: error.currentVersion } : {};
}

function checkOf(error: Error): Record<string, unknown> {
  return error instanceof AdjustmentRefusedError ? { check: error.check } : {};
}
