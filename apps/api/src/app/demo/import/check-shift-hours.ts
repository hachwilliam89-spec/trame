import {
  BreakOutsideShiftError,
  EmptyShiftError,
  ensureValidShiftHours,
  ShiftBreak,
} from '@trame/api/organization/domain';
import type { InvalidParam } from '@trame/platform/problem-details';
import type { DemoScenarioImportV1 } from '@trame/shared/contracts';

type ImportedShiftTemplate = DemoScenarioImportV1['shiftTemplates'][number];

/** Contrôle les heures d'un créneau importé avec les règles du domaine, celles d'une création. */
export function findShiftHoursErrors(
  shiftTemplate: ImportedShiftTemplate,
  index: number,
): InvalidParam[] {
  try {
    ensureValidShiftHours({
      start: Temporal.PlainTime.from(shiftTemplate.startTime),
      end: Temporal.PlainTime.from(shiftTemplate.endTime),
      break: ShiftBreak.of(
        Temporal.PlainTime.from(shiftTemplate.break.startTime),
        shiftTemplate.break.durationMinutes,
      ),
    });
    return [];
  } catch (error) {
    return [toInvalidParam(error, `#/shiftTemplates/${String(index)}`)];
  }
}

function toInvalidParam(error: unknown, shiftPointer: string): InvalidParam {
  if (error instanceof EmptyShiftError) {
    return { pointer: `${shiftPointer}/endTime`, detail: error.message, code: 'empty_shift' };
  }
  if (error instanceof BreakOutsideShiftError) {
    return {
      pointer: `${shiftPointer}/break/startTime`,
      detail: error.message,
      code: 'break_outside_shift',
    };
  }
  throw error;
}
