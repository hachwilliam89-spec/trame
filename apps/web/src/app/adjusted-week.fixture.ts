import { problemTypes } from '@trame/shared/contracts/problem-types';
import type {
  AdjustmentCheckV1,
  AdjustmentViolationV1,
  ScheduleAdjustmentV1,
  ScheduleDraftV1,
  ScheduleGenerationV1,
} from '@trame/shared/contracts/scheduling';
import {
  PlanningHttpError,
  type AdjustmentGateway,
  type DraftRevision,
} from '@trame/web/scheduling/data-access';

/* Une semaine de deux créneaux et son brouillon simulé, pour les écrans qui l'ajustent (US-072). */
export const SITE = '0190f0a0-0000-7000-8000-0000000000d1';
export const MONDAY = '2026-12-07';
export const TUESDAY = '2026-12-08';
export const MORNING = '0190f0a0-0000-7000-8000-000000000011';
export const FORKLIFT = '0190f0a0-0000-7000-8000-000000000021';
export const LICENCE = '0190f0a0-0000-7000-8000-000000000031';
export const CAMILLE = '0190f0a0-0000-7000-8000-000000000041';
export const YANIS = '0190f0a0-0000-7000-8000-000000000042';
export const INES = '0190f0a0-0000-7000-8000-000000000043';
export const LUCAS = '0190f0a0-0000-7000-8000-000000000044';
export const ADDRESS = `/planning?site=${SITE}&semaine=${MONDAY}`;
export const manager = { subject: 'manager-A', organizationId: 'org-A', roles: ['manager'] };
/** Camille Laurent et Yanis Morel échangent leurs créneaux. */
export const PROPOSED_SWAP: ScheduleAdjustmentV1 = {
  removed: [
    { shiftId: 'lundi', employeeId: CAMILLE },
    { shiftId: 'mardi', employeeId: YANIS },
  ],
  added: [
    { shiftId: 'lundi', employeeId: YANIS },
    { shiftId: 'mardi', employeeId: CAMILLE },
  ],
};
export const CALCULATED = [
  { shiftId: 'lundi', employeeId: CAMILLE },
  { shiftId: 'mardi', employeeId: YANIS },
];

export function shift(id: string, date: string, requiredCount: number) {
  return {
    id,
    date,
    shiftTemplateId: MORNING,
    positionId: FORKLIFT,
    startsAt: `${date}T06:00:00+01:00`,
    endsAt: `${date}T13:20:00+01:00`,
    effectiveMinutes: 420,
    requiredSkillIds: [],
    requiredCount,
  };
}

/** Un cariste lundi matin et deux mardi matin, où il manque quelqu'un. */
export function generation(id: string): ScheduleGenerationV1 {
  return {
    id,
    siteId: SITE,
    weekStartsOn: MONDAY,
    status: 'SUCCEEDED',
    problem: {
      weekStartsOn: MONDAY,
      timeZone: 'Europe/Paris',
      shifts: [shift('lundi', MONDAY, 1), shift('mardi', TUESDAY, 2)],
      employees: [CAMILLE, YANIS, INES, LUCAS].map((employeeId) => ({
        id: employeeId,
        qualifications: [],
        contract: { weeklyMinutesMin: 420, weeklyMinutesMax: 2100, absenceMinutes: 0 },
        unavailabilities: [],
      })),
      rules: [
        { id: 'HABILITATION_REQUISE' },
        { id: 'REPOS_QUOTIDIEN_MIN', minimumMinutes: 660 },
        { id: 'VOLUME_CONTRACTUEL' },
      ],
      objective: { mode: 'STANDARD' },
    },
    excludedEmployees: [],
    absenceValuations: [],
    createdAt: '2026-12-10T13:00:00.000Z',
    finishedAt: '2026-12-10T13:02:00.000Z',
    outcome: {
      result: { status: 'OPTIMAL', schedule: { assignments: CALCULATED, shortfalls: [] } },
      checkedRules: ['HABILITATION_REQUISE', 'REPOS_QUOTIDIEN_MIN', 'VOLUME_CONTRACTUEL'],
      solveSeconds: 0.2,
    },
  } as unknown as ScheduleGenerationV1;
}

export const withoutLicence: AdjustmentViolationV1 = {
  ruleId: 'HABILITATION_REQUISE',
  employeeId: LUCAS,
  shiftIds: [],
  blocking: true,
  measure: null,
  missingSkills: [{ skillId: LICENCE, expiredOn: null }],
};

export function hoursToComplete(employeeId: string): AdjustmentViolationV1 {
  return {
    ruleId: 'VOLUME_CONTRACTUEL',
    employeeId,
    shiftIds: [],
    blocking: false,
    measure: { measuredMinutes: 0, limitMinutes: 420 },
    missingSkills: [],
  };
}

/**
 * Moteur simulé, de deux faits seulement : Lucas Girard n'a pas l'habilitation, et une personne
 * retirée sans contrepartie est sous son minimum.
 */
export function judge({ removed, added }: ScheduleAdjustmentV1): AdjustmentCheckV1 {
  const violations: AdjustmentViolationV1[] = [];
  if (added.some((assignment) => assignment.employeeId === LUCAS)) violations.push(withoutLicence);
  for (const { employeeId } of removed) {
    const hasOther = added.some((assignment) => assignment.employeeId === employeeId);
    if (!hasOther) violations.push(hoursToComplete(employeeId));
  }
  return {
    verdict: violations.length === 0 ? 'FEASIBLE' : 'INFEASIBLE',
    accepted: violations.every((violation) => !violation.blocking),
    violations,
    coverage: [],
  };
}

/** Le planning après ces ajustements, et ce que le dernier laisse à compléter. */
function adjustedSchedule(adjustments: readonly ScheduleAdjustmentV1[]) {
  let assignments = CALCULATED;
  let violations: AdjustmentViolationV1[] = [];
  for (const adjustment of adjustments) {
    const isKept = (kept: (typeof CALCULATED)[number]) =>
      !adjustment.removed.some(
        (gone) => gone.shiftId === kept.shiftId && gone.employeeId === kept.employeeId,
      );
    assignments = [...assignments.filter(isKept), ...adjustment.added];
    violations = judge(adjustment).violations;
  }
  return { schedule: { assignments, shortfalls: [] }, violations };
}

interface DraftHistory {
  adjustments: ScheduleAdjustmentV1[];
  undone: ScheduleAdjustmentV1[];
}

function revised({ adjustments, undone }: DraftHistory, revision: DraftRevision): DraftHistory {
  if (revision === 'abandon') return { adjustments: [], undone: [] };
  const [from, to] = revision === 'undo' ? [adjustments, undone] : [undone, adjustments];
  const left = from.slice(0, -1);
  const right = [...to, ...from.slice(-1)];
  return revision === 'undo'
    ? { adjustments: left, undone: right }
    : { adjustments: right, undone: left };
}

/** Brouillon simulé : il garde les ajustements comme la vraie API. */
export function fakeAdjustments() {
  let version = 0;
  let adjustments: ScheduleAdjustmentV1[] = [];
  let undone: ScheduleAdjustmentV1[] = [];

  function draft(generationId: string): ScheduleDraftV1 {
    return {
      generationId,
      version,
      ...adjustedSchedule(adjustments),
      adjustments,
      canUndo: adjustments.length > 0,
      canRedo: undone.length > 0,
      updatedAt: null,
    };
  }

  return {
    draft: vi.fn<AdjustmentGateway['draft']>(async (id) => draft(id)),
    checkAdjustments: vi.fn<AdjustmentGateway['checkAdjustments']>(async (_id, proposed) => {
      // Comme le vrai moteur, qui refuse toute la demande si un ajustement ne change rien.
      if (proposed.some(({ removed, added }) => removed.length + added.length === 0)) {
        throw new PlanningHttpError(409, undefined, { type: 'about:blank' });
      }
      return proposed.map(judge);
    }),
    adjust: vi.fn<AdjustmentGateway['adjust']>(async (id, { adjustment }) => {
      const check = judge(adjustment);
      if (!check.accepted) {
        const type = problemTypes.adjustmentRefused;
        throw new PlanningHttpError(422, undefined, { type, check });
      }
      version += 1;
      adjustments = [...adjustments, adjustment];
      undone = [];
      return draft(id);
    }),
    reviseDraft: vi.fn<AdjustmentGateway['reviseDraft']>(async (id, revision) => {
      version += 1;
      ({ adjustments, undone } = revised({ adjustments, undone }, revision));
      return draft(id);
    }),
    applyProposal: vi.fn<AdjustmentGateway['applyProposal']>(async (id) => {
      version += 1;
      adjustments = [...adjustments, PROPOSED_SWAP];
      return draft(id);
    }),
  };
}

export function person(id: string, firstName: string, lastName: string) {
  return { id, firstName, lastName };
}

export function fakePlanning() {
  const template = {
    id: MORNING,
    siteId: SITE,
    label: 'Matin',
    startTime: '06:00',
    endTime: '13:20',
    break: { startTime: '10:00', durationMinutes: 20 },
    revision: 1,
  };
  const need = (date: string, requiredCount: number) => ({
    date,
    shiftTemplateId: MORNING,
    positionId: FORKLIFT,
    requiredCount,
  });
  return {
    site: vi.fn(async () => ({ id: SITE, name: 'Entrepôt', timeZone: 'Europe/Paris' })),
    positions: vi.fn(async () => [{ id: FORKLIFT, name: 'Cariste' }]),
    skills: vi.fn(async () => [{ id: LICENCE, name: 'CACES 3' }]),
    shiftTemplates: vi.fn(async () => [template]),
    employees: vi.fn(async () => [
      person(CAMILLE, 'Camille', 'Laurent'),
      person(YANIS, 'Yanis', 'Morel'),
      person(INES, 'Inès', 'Fabre'),
      person(LUCAS, 'Lucas', 'Girard'),
    ]),
    week: vi.fn(async () => ({
      latestAttempt: generation('A') as ScheduleGenerationV1 | null,
      latestSchedule: generation('A') as ScheduleGenerationV1 | null,
    })),
    generation: vi.fn(async () => generation('A')),
    start: vi.fn(async () => generation('B')),
    follow: vi.fn(async () => undefined),
    coverage: vi.fn(async () => ({
      siteId: SITE,
      weekStartsOn: MONDAY,
      needs: [need(MONDAY, 1), need(TUESDAY, 2)],
      revision: 1,
      updatedAt: null,
    })),
    ruleParameters: vi.fn(async () => ({
      siteId: SITE,
      rules: [],
      lockedRules: [],
      revision: 0,
      updatedAt: null,
    })),
    absences: vi.fn(async () => []),
    absenceValuations: vi.fn(async () => []),
  };
}
