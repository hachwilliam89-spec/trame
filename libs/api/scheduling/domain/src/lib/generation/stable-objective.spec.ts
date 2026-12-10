import type { ScheduleOutcomeV1 } from '@trame/shared/contracts';
import type { ScheduleGeneration } from './schedule-generation';
import { stableObjectiveFrom, UnusableReferenceGenerationError } from './stable-objective';

const SITE_ID = '0190f0a0-0000-7000-8000-0000000000d1';
const OTHER_SITE_ID = '0190f0a0-0000-7000-8000-0000000000d2';
const MONDAY = Temporal.PlainDate.from('2026-11-23');
const MORNING =
  '2026-11-23/0190f0a0-0000-7000-8000-000000000011/0190f0a0-0000-7000-8000-000000000021';
const AFTERNOON =
  '2026-11-23/0190f0a0-0000-7000-8000-000000000012/0190f0a0-0000-7000-8000-000000000021';
const CAMILLE = '0190f0a0-0000-7000-8000-000000000041';
const SACHA = '0190f0a0-0000-7000-8000-000000000042';

const queued: ScheduleGeneration = {
  id: '0190f0a0-0000-7000-8000-0000000000e1',
  organizationId: '0190f0a0-0000-7000-8000-00000000000a',
  siteId: SITE_ID,
  weekStartsOn: MONDAY,
  status: 'QUEUED',
  problem: {
    weekStartsOn: '2026-11-23',
    timeZone: 'Europe/Paris',
    shifts: [],
    employees: [],
    rules: [],
    objective: { mode: 'STANDARD' },
  },
  parameters: { timeLimitSeconds: 30, workers: 1, seed: 0 },
  excludedEmployees: [],
  absenceValuations: [],
  createdAt: Temporal.Instant.from('2026-11-16T21:00:00Z'),
};

function finished(result: ScheduleOutcomeV1['result']): ScheduleGeneration {
  return {
    ...queued,
    status: 'SUCCEEDED',
    outcome: { result, checkedRules: [], solveSeconds: 0.4 },
    finishedAt: Temporal.Instant.from('2026-11-16T21:00:30Z'),
  };
}

const solved = finished({
  status: 'FEASIBLE',
  schedule: {
    assignments: [
      { shiftId: MORNING, employeeId: SACHA },
      { shiftId: AFTERNOON, employeeId: CAMILLE },
      { shiftId: MORNING, employeeId: CAMILLE },
    ],
    shortfalls: [],
  },
});

describe('Optimiser au plus près d’une génération de référence (US-065)', () => {
  it('garde les affectations du planning de référence, triées pour un problème reproductible', () => {
    expect(stableObjectiveFrom(solved, SITE_ID, MONDAY)).toEqual({
      mode: 'STABLE',
      referenceAssignments: [
        { shiftId: MORNING, employeeId: CAMILLE },
        { shiftId: MORNING, employeeId: SACHA },
        { shiftId: AFTERNOON, employeeId: CAMILLE },
      ],
    });
  });

  it('refuse la génération d’un autre site', () => {
    expect(() => stableObjectiveFrom(solved, OTHER_SITE_ID, MONDAY)).toThrow(
      UnusableReferenceGenerationError,
    );
  });

  it('refuse la génération d’une autre semaine', () => {
    expect(() => stableObjectiveFrom(solved, SITE_ID, MONDAY.add({ weeks: 1 }))).toThrow(
      UnusableReferenceGenerationError,
    );
  });

  it.each<[string, ScheduleGeneration]>([
    ['encore en attente', queued],
    ['en cours', { ...queued, status: 'RUNNING' }],
    ['en échec', { ...queued, status: 'FAILED', failure: 'PROCESSING_FAILED' }],
    ['irréalisable', finished({ status: 'INFEASIBLE', schedule: null })],
    ['sans solution dans le temps imparti', finished({ status: 'UNKNOWN', schedule: null })],
  ])('refuse une génération sans planning : %s', (_case, reference) => {
    expect(() => stableObjectiveFrom(reference, SITE_ID, MONDAY)).toThrow(
      UnusableReferenceGenerationError,
    );
  });
});
