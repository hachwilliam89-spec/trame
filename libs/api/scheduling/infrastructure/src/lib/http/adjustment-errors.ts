import {
  AdjustmentCheckUnavailableError,
  InapplicableAdjustmentError,
  NoScheduleToAdjustError,
  ScheduleGenerationNotFoundError,
} from '@trame/api/scheduling/application';
import { ErrorMappingInterceptor } from '@trame/platform/problem-details';
import { problemTypes } from '@trame/shared/contracts';

/** Erreurs métier de la vérification d'un ajustement, en RFC 9457. */
export const adjustmentErrors = new ErrorMappingInterceptor([
  { error: ScheduleGenerationNotFoundError, status: 404 },
  { error: InapplicableAdjustmentError, status: 409 },
  { error: NoScheduleToAdjustError, status: 422 },
  {
    error: AdjustmentCheckUnavailableError,
    status: 503,
    type: problemTypes.adjustmentCheckUnavailable,
  },
]);
