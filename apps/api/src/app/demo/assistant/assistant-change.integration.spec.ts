import type { PrismaService } from '@trame/api/database';
import { FixedClock } from '@trame/platform/clock';
import {
  type AssistantChangeCheckV1,
  assistantChangeCheckV1,
  type AssistantPlanningV1,
  assistantPlanningV1,
  type SchedulingProblemV1,
  schedulingProblemV1,
} from '@trame/shared/contracts';
import { type AssistedDemo, AssistedDemos } from '../../../testing/assisted-demos';
import { DemoTestApp } from '../../../testing/demo-app';
import { EngineStub } from '../../../testing/engine-stub';

const START = '2026-12-24T10:00:00Z';
const TUESDAY = '2026-12-29';
const WEDNESDAY = '2026-12-30';
const SATURDAY = '2027-01-02';
const HTTP_CONFLICT = 409;
const HTTP_UNAVAILABLE = 503;

type Assignment = NonNullable<AssistantPlanningV1['planning']>['assignments'][number];

describe('changement vérifié par un assistant, sur PostgreSQL (#168)', () => {
  let engine: EngineStub;
  let demo: DemoTestApp;
  let prisma: PrismaService;
  let demos: AssistedDemos;

  beforeAll(async () => {
    engine = await EngineStub.start();
    demo = await DemoTestApp.start(new FixedClock(START), {
      DEMO_MAX_PENDING_GENERATIONS: '100',
      ENGINE_URL: engine.url,
    });
    ({ prisma } = demo);
    demos = new AssistedDemos(demo);
  }, 120_000);

  beforeEach(() => engine.reset());

  afterAll(async () => {
    await demo?.stop();
    await engine?.stop();
  });

  async function check(assisted: AssistedDemo, change: object): Promise<AssistantChangeCheckV1> {
    return assistantChangeCheckV1.parse(await demos.read(assisted, 'check_change', change));
  }

  async function refusalOf(assisted: AssistedDemo, change: object): Promise<string> {
    const { result } = await demos.callTool(assisted, 'check_change', change);
    expect(result?.isError).toBe(true);
    return result?.content?.[0]?.text ?? '';
  }

  async function planningOf(assisted: AssistedDemo) {
    const { planning } = assistantPlanningV1.parse(await demos.read(assisted, 'read_planning', {}));
    if (planning === null) throw new Error('Aucun planning dans cette démonstration.');
    return planning;
  }

  async function assignmentOn(assisted: AssistedDemo, day: string): Promise<Assignment> {
    const { assignments } = await planningOf(assisted);
    const assignment = assignments.find(({ date }) => date === day);
    if (assignment === undefined) throw new Error('Aucune affectation ce jour-là.');
    return assignment;
  }

  async function problemOf({ visitor }: AssistedDemo): Promise<SchedulingProblemV1> {
    return schedulingProblemV1.parse((await demos.firstGeneration(visitor)).problem);
  }

  it('Vérifier un changement possible : l’échange, puis les heures de chacun', async () => {
    const assisted = await demos.calculated();
    const tuesday = await assignmentOn(assisted, TUESDAY);
    const { assignments, plannedHours } = await planningOf(assisted);
    const saturday = assignments.find(
      ({ date, employee }) => date === SATURDAY && employee !== tuesday.employee,
    );
    if (saturday === undefined) throw new Error('Aucune affectation le samedi.');
    const removed = [slotOf(tuesday), slotOf(saturday)];
    const added = [
      { ...slotOf(tuesday), employee: saturday.employee },
      { ...slotOf(saturday), employee: tuesday.employee },
    ];

    const verdict = await check(assisted, { removed, added });

    expect(verdict).toMatchObject({ isAllowed: true, findings: [], hasScenarioChanged: false });
    const minutesOf = (employee: string) =>
      plannedHours.find((hours) => hours.employee === employee)?.weeklyEffectiveMinutes ?? 0;
    expect(verdict.plannedHours).toEqual(
      [tuesday, saturday].map(({ employee }) => ({
        employee,
        weeklyEffectiveMinutesBefore: minutesOf(employee),
        weeklyEffectiveMinutesAfter: minutesOf(employee),
      })),
    );
    const removal = await check(assisted, { removed: [slotOf(tuesday)], added: [] });
    expect(removal.plannedHours).toEqual([
      {
        employee: tuesday.employee,
        weeklyEffectiveMinutesBefore: minutesOf(tuesday.employee),
        weeklyEffectiveMinutesAfter: minutesOf(tuesday.employee) - tuesday.effectiveMinutes,
      },
    ]);
  });

  it('Vérifier un changement interdit : la règle, ses deux durées, et aucun nom', async () => {
    const assisted = await demos.calculated();
    const { shifts, employees } = await problemOf(assisted);
    const first = itemAt(shifts, 0);
    const second = itemAt(shifts, 1);
    engine.answerWith({
      verdict: 'INFEASIBLE',
      accepted: false,
      violations: [
        {
          ruleId: 'REPOS_QUOTIDIEN_MIN',
          employeeId: itemAt(employees, 0).id,
          shiftIds: [first.id, second.id],
          blocking: true,
          measure: { measuredMinutes: 550, limitMinutes: 660 },
          missingSkills: [],
        },
      ],
      coverage: [{ shiftId: first.id, requiredCount: 3, assignedCount: 2 }],
    });
    const people = await prisma.employee.findMany({
      where: { siteId: assisted.visitor.session.siteId },
    });

    const verdict = await check(assisted, {
      removed: [slotOf(await assignmentOn(assisted, TUESDAY))],
      added: [],
    });

    expect(verdict.isAllowed).toBe(false);
    expect(verdict.findings).toEqual([
      {
        ruleId: 'REPOS_QUOTIDIEN_MIN',
        isBlocking: true,
        employee: 'S01',
        explanation: '9 h 10 de repos entre deux créneaux, 11 h au minimum.',
        measuredMinutes: 550,
        limitMinutes: 660,
        shifts: [expect.objectContaining({ date: first.date }), expect.any(Object)],
      },
    ]);
    expect(verdict.coverage).toEqual([
      expect.objectContaining({ requiredPlaces: 3, filledPlaces: 2, missingPlaces: 1 }),
    ]);
    const answer = JSON.stringify(verdict);
    expect(answer).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/);
    for (const { firstName, lastName } of people) {
      expect(answer).not.toContain(firstName);
      expect(answer).not.toContain(lastName);
    }
  });

  it('Heures à compléter et compétence périmée : le moteur dit ce qui bloque', async () => {
    const assisted = await demos.calculated();
    const { employees } = await problemOf(assisted);
    const skill = await prisma.skill.findFirstOrThrow({
      where: { organizationId: (await demos.firstGeneration(assisted.visitor)).organizationId },
    });
    const facts = { employeeId: itemAt(employees, 1).id, shiftIds: [], missingSkills: [] };
    engine.answerWith({
      verdict: 'INFEASIBLE',
      accepted: false,
      violations: [
        {
          ...facts,
          ruleId: 'VOLUME_CONTRACTUEL',
          blocking: false,
          measure: { measuredMinutes: 1260, limitMinutes: 1680 },
        },
        {
          ...facts,
          ruleId: 'HABILITATION_REQUISE',
          blocking: true,
          measure: null,
          missingSkills: [{ skillId: skill.id, expiredOn: '2026-12-01' }],
        },
      ],
    });

    const { findings } = await check(assisted, {
      removed: [slotOf(await assignmentOn(assisted, TUESDAY))],
      added: [],
    });

    expect(findings).toMatchObject([
      {
        isBlocking: false,
        employee: 'S02',
        explanation: '21 h dans la semaine, 28 h au minimum dans son contrat.',
      },
      {
        isBlocking: true,
        measuredMinutes: null,
        explanation: `Compétence « ${skill.name} » expirée depuis le 2026-12-01.`,
      },
    ]);
  });

  it('Demande traduite pour le moteur : le planning affiché, et les vrais identifiants', async () => {
    const assisted = await demos.calculated();
    const { shifts, employees } = await problemOf(assisted);
    const tuesday = await assignmentOn(assisted, TUESDAY);
    const { assignments } = await planningOf(assisted);

    await check(assisted, { removed: [{ ...slotOf(tuesday), employee: 's01' }], added: [] });

    expect(engine.requests).toHaveLength(1);
    const [sent] = engine.requests;
    expect(sent?.assignments).toHaveLength(assignments.length);
    const [removed] = sent?.adjustments[0]?.removed ?? [];
    expect(removed?.employeeId).toBe(employees[0]?.id);
    expect(shifts.find(({ id }) => id === removed?.shiftId)?.date).toBe(TUESDAY);
  });

  it('Rien ne change dans la démo, et la vérification compte comme une lecture', async () => {
    const assisted = await demos.calculated();
    const tuesday = slotOf(await assignmentOn(assisted, TUESDAY));
    const { siteId } = assisted.visitor.session;
    const state = async () => ({
      generations: await prisma.scheduleGeneration.findMany({ where: { siteId } }),
      drafts: await prisma.scheduleDraft.count(),
      messages: await prisma.outboxMessage.count(),
    });
    const reads = () => prisma.demoUsage.count({ where: { kind: 'ASSISTANT_READ' } });
    const before = await state();
    const readsBefore = await reads();

    await check(assisted, { removed: [tuesday], added: [] });

    expect(await state()).toEqual(before);
    expect(await reads()).toBe(readsBefore + 1);
  });

  it('Moteur indisponible : aucun verdict, et une invitation à réessayer', async () => {
    const assisted = await demos.calculated();
    const removed = [slotOf(await assignmentOn(assisted, TUESDAY))];
    engine.failWith(HTTP_UNAVAILABLE);

    expect(await refusalOf(assisted, { removed, added: [] })).toMatch(/indisponible.*Réessayez/);
  });

  it('Changement qui ne correspond plus au planning : relire avant de recommencer', async () => {
    const assisted = await demos.calculated();
    const removed = [slotOf(await assignmentOn(assisted, TUESDAY))];
    engine.failWith(HTTP_CONFLICT);

    expect(await refusalOf(assisted, { removed, added: [] })).toContain('read_planning');
  });

  it('Pas encore de planning : rien à vérifier', async () => {
    const assisted = await demos.calculating();
    const removed = [
      { employee: 'S01', date: TUESDAY, shiftTemplate: 'Matin', position: 'Cariste' },
    ];

    expect(await refusalOf(assisted, { removed, added: [] })).toContain('Aucun planning');
    expect(engine.requests).toEqual([]);
  });

  it.each([
    ['un salarié inconnu', { employee: 'S99' }, 'S01 à S12'],
    ['un poste inconnu', { position: 'Pilote' }, '« Cariste »'],
    ['un créneau inconnu', { shiftTemplate: 'Minuit' }, '« Matin », « Cariste »'],
    ['un jour hors de la semaine', { date: '2027-01-04' }, '2027-01-03'],
  ])('Demande invalide : %s, l’outil dit ce qui est accepté', async (_case, mistake, accepted) => {
    const assisted = await demos.calculated();
    const removed = [{ ...slotOf(await assignmentOn(assisted, TUESDAY)), ...mistake }];

    expect(await refusalOf(assisted, { removed, added: [] })).toContain(accepted);
    expect(engine.requests).toEqual([]);
  });

  it('Un seul changement à la fois : ni vide, ni deux idées sans lien', async () => {
    const assisted = await demos.calculated();
    const tuesday = slotOf(await assignmentOn(assisted, TUESDAY));
    const wednesday = slotOf(await assignmentOn(assisted, WEDNESDAY));
    const unrelated = { ...wednesday, employee: tuesday.employee === 'S05' ? 'S06' : 'S05' };

    expect(await refusalOf(assisted, { removed: [], added: [] })).toContain('Un seul changement');
    expect(await refusalOf(assisted, { removed: [tuesday, wednesday], added: [] })).toContain(
      'Un seul changement',
    );
    expect(await refusalOf(assisted, { removed: [tuesday], added: [unrelated] })).toContain(
      'Un seul changement',
    );
    expect(engine.requests).toEqual([]);
  });

  it('Démonstrations séparées : le moteur ne reçoit que la démo de cet assistant', async () => {
    const first = await demos.calculated();
    const second = await demos.calculated();
    const removed = [slotOf(await assignmentOn(first, TUESDAY))];

    await check(second, { removed, added: [] });

    const sent = JSON.stringify(engine.requests);
    for (const { id } of (await problemOf(first)).employees) {
      expect(sent).not.toContain(id);
    }
  });
});

function slotOf({ employee, date, shiftTemplate, position }: Assignment) {
  return { employee, date, shiftTemplate, position };
}

function itemAt<Item>(items: readonly Item[], index: number): Item {
  const item = items[index];
  if (item === undefined) throw new Error('Démonstration plus petite que prévu.');
  return item;
}
