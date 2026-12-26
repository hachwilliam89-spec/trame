import type { WeekPlanning } from '@trame/api/scheduling/domain';
import { FixedClock } from '@trame/platform/clock';
import { IdempotencyKey } from '@trame/platform/idempotency';
import { SequentialIdGenerator } from '@trame/platform/ids';
import type { AdjustmentViolationV1, ScheduleAdjustmentV1 } from '@trame/shared/contracts';
import {
  InMemoryAdjustmentChecker,
  InMemoryAdjustmentProposals,
  InMemoryScheduleDrafts,
  InMemoryScheduleGenerations,
  InMemoryWeekPlanningSource,
} from '../../testing';
import {
  AdjustmentCheckUnavailableError,
  NoScheduleToAdjustError,
} from '../adjustment/adjustment.errors';
import { AdjustSchedule } from '../draft/adjust-schedule';
import {
  ScenarioChangedError,
  ScheduleDraftChangedError,
  ScheduleSupersededError,
} from '../draft/draft.errors';
import { GetCurrentPlanning } from '../draft/get-current-planning';
import { ReviseScheduleDraft } from '../draft/revise-schedule-draft';
import { StartScheduleGeneration } from '../generation/start-schedule-generation';
import { ApplyProposal } from './apply-proposal';
import { DismissProposal } from './dismiss-proposal';
import {
  ProposalNotFoundError,
  ProposalOutdatedError,
  TooManyPendingProposalsError,
} from './proposal.errors';
import { ProposeAdjustment } from './propose-adjustment';
import { ReviewProposals } from './review-proposals';

const organizationId = '0190f0a0-0000-7000-8000-00000000000a';
const anotherOrganizationId = '0190f0a0-0000-7000-8000-00000000000b';
const siteId = '0190f0a0-0000-7000-8000-0000000000d1';
const CAMILLE = '0190f0a0-0000-7000-8000-000000000041';
const INES = '0190f0a0-0000-7000-8000-000000000043';
const TEMPLATE = '0190f0a0-0000-7000-8000-000000000011';
const POSITION = '0190f0a0-0000-7000-8000-000000000021';
const weekStartsOn = Temporal.PlainDate.from('2026-11-23');
const withCamille = { shiftId: `2026-11-23/${TEMPLATE}/${POSITION}`, employeeId: CAMILLE };

const withInes = { ...withCamille, employeeId: INES };
const giveToInes: ScheduleAdjustmentV1 = { removed: [withCamille], added: [withInes] };
const removeCamille: ScheduleAdjustmentV1 = { removed: [withCamille], added: [] };
const shortRest: AdjustmentViolationV1 = {
  ruleId: 'REPOS_QUOTIDIEN_MIN',
  employeeId: INES,
  shiftIds: [withInes.shiftId],
  blocking: true,
  measure: { measuredMinutes: 550, limitMinutes: 660 },
  missingSkills: [],
};
const refusedByEngine = {
  verdict: 'INFEASIBLE' as const,
  accepted: false,
  violations: [shortRest],
};

const week: WeekPlanning = {
  siteId,
  weekStartsOn,
  timeZone: 'Europe/Paris',
  shifts: [
    {
      date: weekStartsOn,
      shiftTemplateId: TEMPLATE,
      positionId: POSITION,
      startsAt: Temporal.Instant.from('2026-11-23T05:00:00Z'),
      endsAt: Temporal.Instant.from('2026-11-23T12:20:00Z'),
      effectiveMinutes: 420,
      breaks: [],
      requiredSkillIds: [],
      requiredCount: 1,
    },
  ],
  employees: [employee(CAMILLE), employee(INES)],
  absences: [],
  absenceValuations: [],
  employeesWithAbsenceToDefine: [],
  ruleLimits: {
    minimumDailyRestMinutes: 660,
    maximumDailyMinutes: 600,
    maximumWeeklyMinutes: 2880,
  },
};

function employee(id: string): WeekPlanning['employees'][number] {
  const startsOn = Temporal.PlainDate.from('2026-01-05');
  return {
    id,
    qualifications: [],
    contracts: [{ weeklyMinutesMin: 0, weeklyMinutesMax: 2100, startsOn, endsOn: undefined }],
  };
}

describe('Propositions d’un assistant (#168)', () => {
  let generations: InMemoryScheduleGenerations;
  let source: InMemoryWeekPlanningSource;
  let checker: InMemoryAdjustmentChecker;
  let start: StartScheduleGeneration;
  let adjustSchedule: AdjustSchedule;
  let reviseDraft: ReviseScheduleDraft;
  let getCurrentPlanning: GetCurrentPlanning;
  let propose: ProposeAdjustment;
  let review: ReviewProposals;
  let apply: ApplyProposal;
  let dismiss: DismissProposal;
  let clock: FixedClock;
  let generationId: string;

  beforeEach(async () => {
    clock = new FixedClock('2026-11-17T10:00:00Z');
    generations = new InMemoryScheduleGenerations();
    const drafts = new InMemoryScheduleDrafts();
    const proposals = new InMemoryAdjustmentProposals();
    const ids = new SequentialIdGenerator();
    source = new InMemoryWeekPlanningSource();
    source.define(organizationId, week);
    checker = new InMemoryAdjustmentChecker();
    start = new StartScheduleGeneration(generations, source, clock, ids);
    adjustSchedule = new AdjustSchedule(generations, drafts, source, checker, clock);
    reviseDraft = new ReviseScheduleDraft(generations, drafts, clock);
    getCurrentPlanning = new GetCurrentPlanning(generations, drafts, source);
    review = new ReviewProposals(proposals, getCurrentPlanning, checker);
    propose = new ProposeAdjustment({ proposals, checker, clock, ids }, getCurrentPlanning, review);
    apply = new ApplyProposal(proposals, review, adjustSchedule, clock);
    dismiss = new DismissProposal(proposals, clock);
    generationId = await calculate('first');
    clock.set('2026-11-17T10:05:00Z');
  });

  async function launch(key: string): Promise<string> {
    const request = { organizationId, siteId, weekStartsOn, key: IdempotencyKey.of(key) };
    return (await start.execute(request)).id;
  }

  async function calculate(key: string): Promise<string> {
    const id = await launch(key);
    generations.finish(id, {
      status: 'OPTIMAL',
      schedule: { assignments: [withCamille], shortfalls: [] },
    });
    return id;
  }

  const target = { organizationId, siteId, weekStartsOn };
  const reviewed = () => review.execute(target);
  const assignments = async () =>
    (await getCurrentPlanning.execute(target)).planning?.adjusted.schedule.assignments;

  async function proposed(adjustment = giveToInes): Promise<string> {
    const { proposal } = await propose.execute({ ...target, generationId, adjustment });
    if (proposal === undefined) throw new Error('La proposition a été refusée.');
    return proposal.id;
  }

  function adjust(adjustment: ScheduleAdjustmentV1, expectedVersion = 0) {
    return adjustSchedule.execute({ organizationId, generationId, expectedVersion, adjustment });
  }

  it('Proposer un changement : il attend, et le planning ne change pas', async () => {
    const proposalId = await proposed();

    expect(await reviewed()).toMatchObject([
      { proposal: { id: proposalId, status: 'PENDING' }, check: { accepted: true } },
    ]);
    expect(await assignments()).toEqual([withCamille]);
  });

  it('Proposer un changement interdit : aucune proposition, et la règle est rendue', async () => {
    checker.answerWith(refusedByEngine);

    const result = await propose.execute({ ...target, generationId, adjustment: giveToInes });

    expect(result).toMatchObject({ proposal: undefined, check: { violations: [shortRest] } });
    expect(await reviewed()).toEqual([]);
  });

  it('Proposer deux fois le même changement n’en crée qu’un', async () => {
    expect(await proposed()).toBe(await proposed());
    expect(await reviewed()).toHaveLength(1);
  });

  it('Appliquer : le moteur vérifie de nouveau, le planning change et s’annule', async () => {
    const proposalId = await proposed();
    const checksBefore = checker.requests.length;

    const adjusted = await apply.execute({ organizationId, proposalId, expectedVersion: 0 });

    expect(checker.requests.length).toBeGreaterThan(checksBefore);
    expect(adjusted.schedule.assignments).toEqual([withInes]);
    expect(await reviewed()).toEqual([]);
    expect(await review.recent(target)).toMatchObject([{ status: 'APPLIED' }]);
    await reviseDraft.execute({
      organizationId,
      generationId,
      expectedVersion: 1,
      revision: 'UNDO',
    });
    expect(await assignments()).toEqual([withCamille]);
  });

  it('Appliquer deux fois : la seconde demande est refusée', async () => {
    const proposalId = await proposed();
    await apply.execute({ organizationId, proposalId, expectedVersion: 0 });

    const again = apply.execute({ organizationId, proposalId, expectedVersion: 1 });

    await expect(again).rejects.toThrow(ProposalOutdatedError);
  });

  it('Refuser : la proposition disparaît et le planning ne change pas', async () => {
    const proposalId = await proposed();

    await dismiss.execute({ organizationId, proposalId });

    expect(await reviewed()).toEqual([]);
    expect(await review.recent(target)).toMatchObject([{ status: 'REFUSED' }]);
    expect(await assignments()).toEqual([withCamille]);
  });

  it('Heures à compléter : l’écart est rendu avec la proposition, qui reste applicable', async () => {
    const hoursToComplete = {
      ...shortRest,
      ruleId: 'VOLUME_CONTRACTUEL' as const,
      blocking: false,
    };
    checker.answerWith({ verdict: 'INFEASIBLE', violations: [hoursToComplete] });
    const proposalId = await proposed();

    expect(await reviewed()).toMatchObject([{ check: { violations: [hoursToComplete] } }]);
    const adjusted = await apply.execute({ organizationId, proposalId, expectedVersion: 0 });
    expect(adjusted.violations).toEqual([hoursToComplete]);
  });

  it('Plusieurs propositions : la seconde est dépassée si elle touche le même créneau', async () => {
    const first = await proposed(giveToInes);
    const second = await proposed(removeCamille);

    await apply.execute({ organizationId, proposalId: first, expectedVersion: 0 });

    expect(await reviewed()).toMatchObject([
      { proposal: { id: second, status: 'OUTDATED' }, check: undefined },
    ]);
  });

  it('Plusieurs propositions : dépassée aussi si une règle la refuse désormais', async () => {
    const proposalId = await proposed();
    checker.answerWith(refusedByEngine);

    expect(await reviewed()).toMatchObject([
      { proposal: { id: proposalId, status: 'OUTDATED' }, check: undefined },
    ]);
  });

  it.each<[string, () => Promise<unknown>]>([
    ['un de ses créneaux est ajusté', () => adjust(removeCamille)],
    ['un calcul est relancé', () => launch('second')],
    ['un calcul plus récent a donné un planning', () => calculate('second')],
    [
      'le scénario est modifié',
      async () => source.define(organizationId, { ...week, employees: [employee(CAMILLE)] }),
    ],
  ])('Proposition dépassée quand %s : elle ne s’applique plus', async (_case, change) => {
    const proposalId = await proposed();
    clock.set('2026-11-17T10:10:00Z');
    await change();
    const before = await assignments();

    const attempt = apply.execute({ organizationId, proposalId, expectedVersion: 0 });

    await expect(attempt).rejects.toThrow(ProposalOutdatedError);
    expect(await reviewed()).toMatchObject([{ proposal: { status: 'OUTDATED' } }]);
    expect(await assignments()).toEqual(before);
  });

  it('Une proposition dépassée le reste, même si le planning revient en arrière', async () => {
    await proposed();
    await adjust(removeCamille);
    await reviewed();

    await reviseDraft.execute({
      organizationId,
      generationId,
      expectedVersion: 1,
      revision: 'UNDO',
    });

    expect(await reviewed()).toMatchObject([{ proposal: { status: 'OUTDATED' } }]);
  });

  it('Retirer une proposition dépassée : elle disparaît, mais reste connue comme dépassée', async () => {
    const proposalId = await proposed();
    await adjust(removeCamille);
    await reviewed();

    await dismiss.execute({ organizationId, proposalId });

    expect(await reviewed()).toEqual([]);
    expect(await review.recent(target)).toMatchObject([{ status: 'OUTDATED' }]);
  });

  it('Un ajustement ailleurs dans le planning ne dépasse pas la proposition', async () => {
    const anotherDay = Temporal.PlainDate.from('2026-11-24');
    const [monday] = week.shifts;
    if (monday === undefined) throw new Error('Semaine sans créneau.');
    source.define(organizationId, { ...week, shifts: [monday, { ...monday, date: anotherDay }] });
    generationId = await calculate('two-days');
    clock.set('2026-11-17T10:10:00Z');
    const proposalId = await proposed();
    const tuesday = { ...withCamille, shiftId: `2026-11-24/${TEMPLATE}/${POSITION}` };
    await adjust({ removed: [], added: [tuesday] });

    const adjusted = await apply.execute({ organizationId, proposalId, expectedVersion: 1 });

    expect(adjusted.schedule.assignments).toEqual(expect.arrayContaining([tuesday, withInes]));
  });

  it('Planning ajusté sous les yeux du visiteur : rien n’est appliqué, elle attend encore', async () => {
    const proposalId = await proposed();

    const attempt = apply.execute({ organizationId, proposalId, expectedVersion: 7 });

    await expect(attempt).rejects.toThrow(ScheduleDraftChangedError);
    expect(await reviewed()).toMatchObject([{ proposal: { status: 'PENDING' } }]);
  });

  it('Trop de propositions : la sixième est refusée, puis une place se libère', async () => {
    source.define(organizationId, weekOfSixDays());
    generationId = await calculate('six-days');
    clock.set('2026-11-17T10:10:00Z');
    const ids: string[] = [];
    for (let day = 0; day < 5; day++) ids.push(await proposed(addInesOn(day)));

    await expect(proposed(addInesOn(5))).rejects.toThrow(TooManyPendingProposalsError);
    await dismiss.execute({ organizationId, proposalId: ids[0] ?? '' });
    await expect(proposed(addInesOn(5))).resolves.toBeDefined();
  });

  it('Moteur indisponible : rien n’est proposé ni appliqué, et la liste reste lisible', async () => {
    const proposalId = await proposed();
    checker.failWith(new AdjustmentCheckUnavailableError());

    await expect(proposed(removeCamille)).rejects.toThrow(AdjustmentCheckUnavailableError);
    const attempt = apply.execute({ organizationId, proposalId, expectedVersion: 0 });
    await expect(attempt).rejects.toThrow(AdjustmentCheckUnavailableError);
    expect(await reviewed()).toMatchObject([
      { proposal: { id: proposalId, status: 'PENDING' }, check: undefined },
    ]);
    expect(await assignments()).toEqual([withCamille]);
  });

  it('Rien à proposer sur un scénario modifié, un calcul en cours ou un planning remplacé', async () => {
    source.define(organizationId, { ...week, employees: [employee(CAMILLE)] });
    await expect(proposed()).rejects.toThrow(ScenarioChangedError);
    source.define(organizationId, week);
    const second = await launch('second');
    await expect(proposed()).rejects.toThrow(ScheduleSupersededError);
    generations.finish(second, {
      status: 'OPTIMAL',
      schedule: { assignments: [withCamille], shortfalls: [] },
    });
    await expect(proposed()).rejects.toThrow(ScheduleSupersededError);
  });

  it('Sans planning affiché, rien à proposer', async () => {
    const query = { ...target, weekStartsOn: Temporal.PlainDate.from('2026-11-30') };

    const attempt = propose.execute({ ...query, generationId, adjustment: giveToInes });

    await expect(attempt).rejects.toThrow(NoScheduleToAdjustError);
  });

  it('Organisations séparées : la proposition d’une autre est introuvable', async () => {
    const proposalId = await proposed();
    const other = { organizationId: anotherOrganizationId, proposalId };

    await expect(apply.execute({ ...other, expectedVersion: 0 })).rejects.toThrow(
      ProposalNotFoundError,
    );
    await expect(dismiss.execute(other)).rejects.toThrow(ProposalNotFoundError);
    expect(await review.execute({ ...target, organizationId: anotherOrganizationId })).toEqual([]);
  });
});

function weekOfSixDays(): WeekPlanning {
  const [monday] = week.shifts;
  if (monday === undefined) throw new Error('Semaine sans créneau.');
  const shifts = Array.from({ length: 6 }, (_, days) => ({
    ...monday,
    date: weekStartsOn.add({ days }),
    requiredCount: 2,
  }));
  return { ...week, shifts };
}

function addInesOn(day: number): ScheduleAdjustmentV1 {
  const date = weekStartsOn.add({ days: day }).toString();
  return { removed: [], added: [{ shiftId: `${date}/${TEMPLATE}/${POSITION}`, employeeId: INES }] };
}
