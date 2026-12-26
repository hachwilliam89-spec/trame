import { DefineWeeklyCoverage, GetWeeklyCoverage } from '@trame/api/demand/application';
import {
  InMemorySiteCatalog,
  InMemoryWeeklyCoverageRepository,
} from '@trame/api/demand/application/testing';
import {
  CreatePosition,
  CreateShiftTemplate,
  CreateSite,
  CreateSkill,
  GetPosition,
  GetShiftTemplateDurations,
  GetSite,
  RedefineShiftTemplate,
} from '@trame/api/organization/application';
import {
  InMemoryPositionRepository,
  InMemoryShiftTemplateRepository,
  InMemorySiteRepository,
  InMemorySkillRepository,
} from '@trame/api/organization/application/testing';
import { DefineSiteRuleParameters, GetSiteRuleParameters } from '@trame/api/rules/application';
import {
  InMemorySiteCatalog as InMemoryRulesSiteCatalog,
  InMemorySiteRuleParametersRepository,
} from '@trame/api/rules/application/testing';
import { StartScheduleGeneration } from '@trame/api/scheduling/application';
import { InMemoryScheduleGenerations } from '@trame/api/scheduling/application/testing';
import {
  composeSchedulingProblem,
  isSameScenario,
  NoCoverageNeedError,
} from '@trame/api/scheduling/domain';
import {
  AbsenceWeekReferenceFreezer,
  CreateContract,
  CreateEmployee,
  DeclareAbsence,
  ListContracts,
  ListEmployees,
  PendingWeekReferences,
  PrepareWeekAbsences,
} from '@trame/api/staff/application';
import {
  InMemoryAbsenceRepository,
  InMemoryAbsenceWeekReferenceRepository,
  InMemoryContractRepository,
  InMemoryEmployeeRepository,
  InMemoryOrganizationCatalog,
  InMemoryPlanningReferenceSource,
  InMemoryWeekAbsencesSnapshotReader,
} from '@trame/api/staff/application/testing';
import { FixedClock } from '@trame/platform/clock';
import { IdempotencyKey } from '@trame/platform/idempotency';
import { SequentialIdGenerator } from '@trame/platform/ids';
import { OrganizationPlanningReader } from './organization-planning.reader';
import { StaffPlanningReader } from './staff-planning.reader';
import { WeekPlanningAdapter } from './week-planning.adapter';

const ORGANIZATION_A = '0190f0a0-0000-7000-8000-00000000000a';
const ORGANIZATION_B = '0190f0a0-0000-7000-8000-00000000000b';
const MONDAY = Temporal.PlainDate.from('2026-11-23');
const WEEK_OF_30_NOVEMBER = Temporal.PlainDate.from('2026-11-30');

function parisInstant(localDateTime: string): Temporal.Instant {
  return Temporal.Instant.from(`${localDateTime}+01:00`);
}

function sixDaysFrom(weekStartsOn: Temporal.PlainDate): Temporal.PlainDate[] {
  return [0, 1, 2, 3, 4, 5].map((offset) => weekStartsOn.add({ days: offset }));
}
const clock = new FixedClock(Temporal.Instant.from('2026-11-15T08:00:00Z'));

async function setUp() {
  const ids = new SequentialIdGenerator();
  const sites = new InMemorySiteRepository();
  const skills = new InMemorySkillRepository();
  const positions = new InMemoryPositionRepository();
  const shiftTemplates = new InMemoryShiftTemplateRepository();
  const site = await new CreateSite(sites, clock, ids).execute({
    organizationId: ORGANIZATION_A,
    code: 'DEMO',
    name: 'Entrepôt de démonstration',
    timeZone: 'Europe/Paris',
  });
  const caces = await new CreateSkill(skills, clock, ids).execute({
    organizationId: ORGANIZATION_A,
    name: 'CACES R489 catégorie 3',
  });
  const forklift = await new CreatePosition(sites, skills, positions, clock, ids).execute({
    organizationId: ORGANIZATION_A,
    siteId: site.id,
    name: 'Cariste',
    skillIds: [caces.id],
  });
  const morning = await new CreateShiftTemplate(sites, shiftTemplates, clock, ids).execute({
    organizationId: ORGANIZATION_A,
    siteId: site.id,
    label: 'Matin',
    start: Temporal.PlainTime.from('06:00'),
    end: Temporal.PlainTime.from('13:20'),
    break: { start: Temporal.PlainTime.from('10:00'), durationMinutes: 20 },
  });

  const night = await new CreateShiftTemplate(sites, shiftTemplates, clock, ids).execute({
    organizationId: ORGANIZATION_A,
    siteId: site.id,
    label: 'Nuit',
    start: Temporal.PlainTime.from('22:00'),
    end: Temporal.PlainTime.from('06:00'),
    break: { start: Temporal.PlainTime.from('02:00'), durationMinutes: 20 },
  });

  const siteCatalog = new InMemorySiteCatalog();
  siteCatalog.addSite(ORGANIZATION_A, site.id);
  siteCatalog.addShiftTemplate(ORGANIZATION_A, site.id, morning.id);
  siteCatalog.addShiftTemplate(ORGANIZATION_A, site.id, night.id);
  siteCatalog.addPosition(ORGANIZATION_A, site.id, forklift.id);
  const coverages = new InMemoryWeeklyCoverageRepository();
  await new DefineWeeklyCoverage(siteCatalog, coverages, clock).execute({
    organizationId: ORGANIZATION_A,
    siteId: site.id,
    weekStartsOn: MONDAY,
    needs: [
      {
        date: MONDAY,
        shiftTemplateId: morning.id,
        positionId: forklift.id,
        requiredCount: 2,
      },
    ],
    expectedRevision: 0,
  });

  const organizationCatalog = new InMemoryOrganizationCatalog();
  organizationCatalog.addSite(ORGANIZATION_A, site.id);
  organizationCatalog.addSkill(ORGANIZATION_A, caces.id);
  const employees = new InMemoryEmployeeRepository();
  const contracts = new InMemoryContractRepository();
  const createEmployee = new CreateEmployee(organizationCatalog, employees, clock, ids);
  const driver = await createEmployee.execute({
    organizationId: ORGANIZATION_A,
    siteId: site.id,
    firstName: 'Camille',
    lastName: 'Martin',
    qualifications: [{ skillId: caces.id, expiresOn: Temporal.PlainDate.from('2026-11-25') }],
  });
  await new CreateContract(employees, contracts, clock, ids).execute({
    organizationId: ORGANIZATION_A,
    employeeId: driver.id,
    weeklyMinutesMin: 1680,
    weeklyMinutesMax: 2100,
    startsOn: Temporal.PlainDate.from('2026-01-05'),
    endsOn: undefined,
  });

  const references = new InMemoryAbsenceWeekReferenceRepository(employees);
  const absences = new InMemoryAbsenceRepository(employees, references);
  const planningReferences = new InMemoryPlanningReferenceSource();
  const freezer = new AbsenceWeekReferenceFreezer(
    organizationCatalog,
    contracts,
    references,
    planningReferences,
  );
  const declareAbsence = new DeclareAbsence(employees, absences, freezer, clock, ids);
  const prepareWeekAbsences = new PrepareWeekAbsences(
    organizationCatalog,
    new InMemoryWeekAbsencesSnapshotReader(absences, references),
    new PendingWeekReferences(employees, freezer, references, clock),
  );
  const defineNeeds = (
    weekStartsOn: Temporal.PlainDate,
    days: Temporal.PlainDate[],
    shiftTemplateId = morning.id,
  ) =>
    new DefineWeeklyCoverage(siteCatalog, coverages, clock).execute({
      organizationId: ORGANIZATION_A,
      siteId: site.id,
      weekStartsOn,
      needs: days.map((date) => ({
        date,
        shiftTemplateId,
        positionId: forklift.id,
        requiredCount: 1,
      })),
      expectedRevision: 0,
    });
  /** Allonge le créneau du matin à 06:00–14:20, pause inchangée (US-094). */
  const lengthenMorning = () =>
    new RedefineShiftTemplate(sites, shiftTemplates, clock).execute({
      organizationId: ORGANIZATION_A,
      siteId: site.id,
      shiftTemplateId: morning.id,
      label: 'Matin',
      start: Temporal.PlainTime.from('06:00'),
      end: Temporal.PlainTime.from('14:20'),
      break: { start: Temporal.PlainTime.from('10:00'), durationMinutes: 20 },
      expectedRevision: 1,
    });
  /** Redéfinit le besoin du lundi matin de la semaine du 23, sur la révision lue (US-094). */
  const redefineMondayMorning = (requiredCount: number, expectedRevision: number) =>
    new DefineWeeklyCoverage(siteCatalog, coverages, clock).execute({
      organizationId: ORGANIZATION_A,
      siteId: site.id,
      weekStartsOn: MONDAY,
      needs: [
        { date: MONDAY, shiftTemplateId: morning.id, positionId: forklift.id, requiredCount },
      ],
      expectedRevision,
    });

  const rulesSiteCatalog = new InMemoryRulesSiteCatalog();
  rulesSiteCatalog.addSite(ORGANIZATION_A, site.id);
  const ruleParameters = new InMemorySiteRuleParametersRepository();
  /** Redéfinit les règles du site sur la révision lue, au nom d'un manager (US-094). */
  const defineRules = (
    organizationId: string,
    values: {
      REPOS_QUOTIDIEN_MIN: number;
      DUREE_QUOTIDIENNE_MAX: number;
      DUREE_HEBDOMADAIRE_MAX: number;
    },
    expectedRevision = 0,
  ) =>
    new DefineSiteRuleParameters(rulesSiteCatalog, ruleParameters, clock).execute({
      organizationId,
      siteId: site.id,
      values,
      expectedRevision,
      updatedBy: '0190f0a0-0000-7000-8000-0000000000a2',
    });

  const adapter = new WeekPlanningAdapter(
    new OrganizationPlanningReader(
      new GetSite(sites),
      new GetPosition(sites, positions),
      new GetShiftTemplateDurations(sites, shiftTemplates),
    ),
    new StaffPlanningReader(
      new ListEmployees(organizationCatalog, employees),
      new ListContracts(employees, contracts),
      prepareWeekAbsences,
    ),
    new GetWeeklyCoverage(siteCatalog, coverages),
    new GetSiteRuleParameters(rulesSiteCatalog, ruleParameters),
  );
  const declareDriverAbsent = (start: string, end: string) =>
    declareAbsence.execute({
      organizationId: ORGANIZATION_A,
      employeeId: driver.id,
      startsAt: parisInstant(start),
      endsAt: parisInstant(end),
      reason: 'LEAVE',
    });
  return {
    adapter,
    site,
    caces,
    forklift,
    morning,
    night,
    driver,
    planningReferences,
    defineNeeds,
    redefineMondayMorning,
    lengthenMorning,
    declareDriverAbsent,
    defineRules,
    rulesSiteCatalog,
    ids,
  };
}

const LEGAL_VALUES = {
  REPOS_QUOTIDIEN_MIN: 660,
  DUREE_QUOTIDIENNE_MAX: 600,
  DUREE_HEBDOMADAIRE_MAX: 2880,
};

describe('Lecture d’une semaine pour la génération (organization, demand, staff)', () => {
  it('assemble les besoins, leurs horaires dans le fuseau du site et les salariés', async () => {
    const { adapter, site, caces, forklift, morning, driver } = await setUp();

    const planning = await adapter.read(ORGANIZATION_A, site.id, MONDAY);

    expect(planning).toMatchObject({ siteId: site.id, timeZone: 'Europe/Paris' });
    expect(planning?.shifts).toHaveLength(1);
    const [shift] = planning?.shifts ?? [];
    expect(shift).toMatchObject({
      shiftTemplateId: morning.id,
      positionId: forklift.id,
      effectiveMinutes: 420,
      requiredSkillIds: [caces.id],
      requiredCount: 2,
    });
    expect(shift?.date.equals(MONDAY)).toBe(true);
    expect(shift?.startsAt.equals(Temporal.Instant.from('2026-11-23T05:00:00Z'))).toBe(true);
    expect(shift?.endsAt.equals(Temporal.Instant.from('2026-11-23T12:20:00Z'))).toBe(true);
    expect(planning?.employees).toHaveLength(1);
    expect(planning?.employees[0]).toMatchObject({
      id: driver.id,
      qualifications: [{ skillId: caces.id }],
      contracts: [{ weeklyMinutesMin: 1680, weeklyMinutesMax: 2100, endsOn: undefined }],
    });
  });

  describe('paramètres des règles du site (US-094)', () => {
    it('BDD : un site sans paramètre défini applique les valeurs légales', async () => {
      const { adapter, site } = await setUp();

      const planning = await adapter.read(ORGANIZATION_A, site.id, MONDAY);

      expect(planning?.ruleLimits).toEqual({
        minimumDailyRestMinutes: 660,
        maximumDailyMinutes: 600,
        maximumWeeklyMinutes: 2880,
      });
    });

    it('BDD : 30 h par semaine, la génération suivante les applique, une génération lancée avant garde 48 h', async () => {
      const { adapter, site, defineRules, ids } = await setUp();
      const start = new StartScheduleGeneration(
        new InMemoryScheduleGenerations(),
        adapter,
        clock,
        ids,
      );
      const launch = (key: string) =>
        start.execute({
          organizationId: ORGANIZATION_A,
          siteId: site.id,
          weekStartsOn: MONDAY,
          key: IdempotencyKey.of(key),
        });
      const before = await launch('avant');

      await defineRules(ORGANIZATION_A, { ...LEGAL_VALUES, DUREE_HEBDOMADAIRE_MAX: 1800 });
      const after = await launch('apres');

      const weeklyMaximum = { id: 'DUREE_HEBDOMADAIRE_MAX' };
      expect(before.problem.rules).toContainEqual({ ...weeklyMaximum, maximumMinutes: 2880 });
      expect(after.problem.rules).toContainEqual({ ...weeklyMaximum, maximumMinutes: 1800 });
    });

    it('BDD : matin allongé à 06:00–14:20 et 7 h par jour, la génération part avec un avertissement', async () => {
      const { adapter, site, defineRules, lengthenMorning, ids } = await setUp();
      await lengthenMorning();
      await defineRules(ORGANIZATION_A, { ...LEGAL_VALUES, DUREE_QUOTIDIENNE_MAX: 420 });

      const generation = await new StartScheduleGeneration(
        new InMemoryScheduleGenerations(),
        adapter,
        clock,
        ids,
      ).execute({
        organizationId: ORGANIZATION_A,
        siteId: site.id,
        weekStartsOn: MONDAY,
        key: IdempotencyKey.of('matin-allonge'),
      });

      expect(generation.status).toBe('QUEUED');
      expect(generation.warnings).toEqual([
        {
          code: 'SHIFT_LONGER_THAN_DAILY_MAXIMUM',
          shiftId: generation.problem.shifts[0]?.id,
          effectiveMinutes: 480,
          maximumMinutes: 420,
        },
      ]);
    });

    it('BDD isolation : les paramètres d’une autre organisation ne changent rien à ce site', async () => {
      const { adapter, site, defineRules, rulesSiteCatalog } = await setUp();
      rulesSiteCatalog.addSite(ORGANIZATION_B, site.id);
      await defineRules(ORGANIZATION_B, { ...LEGAL_VALUES, DUREE_HEBDOMADAIRE_MAX: 1800 });

      const planning = await adapter.read(ORGANIZATION_A, site.id, MONDAY);

      expect(planning?.ruleLimits.maximumWeeklyMinutes).toBe(2880);
    });
  });

  describe('horaires de créneau modifiés (US-094)', () => {
    it('BDD : la génération suivante compose le matin allongé, une génération lancée avant garde son instantané', async () => {
      const { adapter, site, lengthenMorning, ids } = await setUp();
      const generations = new InMemoryScheduleGenerations();
      const start = new StartScheduleGeneration(generations, adapter, clock, ids);
      const launch = (key: string) =>
        start.execute({
          organizationId: ORGANIZATION_A,
          siteId: site.id,
          weekStartsOn: MONDAY,
          key: IdempotencyKey.of(key),
        });
      const before = await launch('avant');

      await lengthenMorning();
      const after = await launch('apres');

      const [shiftBefore] = before.problem.shifts;
      const [shiftAfter] = after.problem.shifts;
      expect(shiftAfter).toMatchObject({
        startsAt: '2026-11-23T06:00:00+01:00',
        endsAt: '2026-11-23T14:20:00+01:00',
        effectiveMinutes: 480,
      });
      expect(shiftBefore).toMatchObject({
        endsAt: '2026-11-23T13:20:00+01:00',
        effectiveMinutes: 420,
      });
      const reread = await generations.findById(ORGANIZATION_A, before.id);
      expect(reread?.problem.shifts[0]).toEqual(shiftBefore);
    });
  });

  describe('besoins modifiés (US-094)', () => {
    it('BDD : un besoin passé à 0 disparaît du problème envoyé au moteur, puis revient recréé', async () => {
      const { adapter, site, redefineMondayMorning } = await setUp();

      await redefineMondayMorning(0, 1);
      const withoutNeed = await adapter.read(ORGANIZATION_A, site.id, MONDAY);
      await redefineMondayMorning(3, 2);
      const recreated = await adapter.read(ORGANIZATION_A, site.id, MONDAY);

      expect(withoutNeed?.shifts).toEqual([]);
      expect(recreated?.shifts.map((shift) => shift.requiredCount)).toEqual([3]);
    });

    it('BDD : une semaine entièrement vide se lit, et le lancement indique qu’il n’y a aucun besoin', async () => {
      const { adapter, site, redefineMondayMorning, ids } = await setUp();
      await redefineMondayMorning(0, 1);
      const generations = new InMemoryScheduleGenerations();
      const start = new StartScheduleGeneration(generations, adapter, clock, ids);
      const key = IdempotencyKey.of('semaine-videe');

      const launch = start.execute({
        organizationId: ORGANIZATION_A,
        siteId: site.id,
        weekStartsOn: MONDAY,
        key,
      });

      await expect(launch).rejects.toThrow(NoCoverageNeedError);
      await expect(launch).rejects.toThrow('Aucun besoin');
      expect(await generations.findByKey(ORGANIZATION_A, key)).toBeUndefined();
    });
  });

  it('rend une semaine sans besoin quand aucun besoin n’a été défini', async () => {
    const { adapter, site } = await setUp();

    const planning = await adapter.read(ORGANIZATION_A, site.id, MONDAY.add({ weeks: 1 }));

    expect(planning?.shifts).toEqual([]);
  });

  describe('absences (US-033)', () => {
    it('BDD : besoins ajoutés après la déclaration, la référence se fige au lancement et le problème porte le minimum restant et l’indisponibilité du lundi', async () => {
      const { adapter, site, driver, planningReferences, defineNeeds, declareDriverAbsent } =
        await setUp();
      await declareDriverAbsent('2026-11-30T00:00', '2026-12-01T00:00');
      await defineNeeds(WEEK_OF_30_NOVEMBER, sixDaysFrom(WEEK_OF_30_NOVEMBER));
      planningReferences.setActivityDays(
        site.id,
        WEEK_OF_30_NOVEMBER,
        sixDaysFrom(WEEK_OF_30_NOVEMBER),
      );

      const planning = await adapter.read(ORGANIZATION_A, site.id, WEEK_OF_30_NOVEMBER);
      if (planning === undefined) {
        throw new Error('La semaine du site doit être lue.');
      }
      const { problem } = composeSchedulingProblem(planning);

      expect(planning.absenceValuations).toEqual([
        {
          employeeId: driver.id,
          absenceMinutes: 4 * 60 + 40,
          method: 'EQUAL_SHARE_OF_ACTIVITY_DAYS',
          weeklyMinimumMinutes: 1680,
          activityDays: sixDaysFrom(WEEK_OF_30_NOVEMBER).map((day) => day.toString()),
          dailyShareMinutes: 4 * 60 + 40,
        },
      ]);
      const [camille] = problem.employees;
      expect(camille?.contract.weeklyMinutesMin).toBe(28 * 60);
      expect(camille?.contract.absenceMinutes).toBe(4 * 60 + 40);
      expect(
        (camille?.contract.weeklyMinutesMin ?? 0) - (camille?.contract.absenceMinutes ?? 0),
      ).toBe(23 * 60 + 20);
      expect(camille?.unavailabilities).toEqual([
        { startsAt: '2026-11-30T00:00:00+01:00', endsAt: '2026-12-01T00:00:00+01:00' },
      ]);
      expect(problem.rules).toContainEqual({ id: 'INDISPONIBILITE' });
    });

    it('une simple lecture ne fige rien : la valorisation reste à définir', async () => {
      const { adapter, site, driver, planningReferences, defineNeeds, declareDriverAbsent } =
        await setUp();
      const days = sixDaysFrom(WEEK_OF_30_NOVEMBER);
      await declareDriverAbsent('2026-11-30T00:00', '2026-12-01T00:00');
      await defineNeeds(WEEK_OF_30_NOVEMBER, days);
      planningReferences.setActivityDays(site.id, WEEK_OF_30_NOVEMBER, days);

      const planning = await adapter.preview(ORGANIZATION_A, site.id, WEEK_OF_30_NOVEMBER);

      expect(planning?.employeesWithAbsenceToDefine).toEqual([driver.id]);
    });

    it('US-073 : relire la semaine ne change pas le scénario, déclarer une absence le change', async () => {
      const { adapter, site, planningReferences, defineNeeds, declareDriverAbsent } = await setUp();
      const days = sixDaysFrom(WEEK_OF_30_NOVEMBER);
      await declareDriverAbsent('2026-11-30T00:00', '2026-12-01T00:00');
      await defineNeeds(WEEK_OF_30_NOVEMBER, days);
      planningReferences.setActivityDays(site.id, WEEK_OF_30_NOVEMBER, days);
      const readProblem = async () => {
        const planning = await adapter.read(ORGANIZATION_A, site.id, WEEK_OF_30_NOVEMBER);
        if (planning === undefined) {
          throw new Error('La semaine du site doit être lue.');
        }
        return composeSchedulingProblem(planning).problem;
      };

      const calculated = await readProblem();
      expect(isSameScenario(calculated, await readProblem())).toBe(true);

      await declareDriverAbsent('2026-12-03T00:00', '2026-12-04T00:00');
      expect(isSameScenario(calculated, await readProblem())).toBe(false);
    });

    it('BDD : semaine sans jour d’activité, la valorisation reste « à définir » et le lancement est refusé faute de besoins', async () => {
      const { adapter, site, driver, declareDriverAbsent, ids } = await setUp();
      await declareDriverAbsent('2026-11-30T00:00', '2026-12-01T00:00');
      const generations = new InMemoryScheduleGenerations();
      const start = new StartScheduleGeneration(generations, adapter, clock, ids);
      const key = IdempotencyKey.of('semaine-sans-besoin');

      const planning = await adapter.read(ORGANIZATION_A, site.id, WEEK_OF_30_NOVEMBER);
      const launch = start.execute({
        organizationId: ORGANIZATION_A,
        siteId: site.id,
        weekStartsOn: WEEK_OF_30_NOVEMBER,
        key,
      });

      expect(planning?.employeesWithAbsenceToDefine).toEqual([driver.id]);
      await expect(launch).rejects.toThrow(NoCoverageNeedError);
      expect(await generations.findByKey(ORGANIZATION_A, key)).toBeUndefined();
    });

    it('BDD : une absence partielle sans durée exclut le salarié de la génération, avec ce motif', async () => {
      const { adapter, site, driver, planningReferences, defineNeeds, declareDriverAbsent, ids } =
        await setUp();
      await defineNeeds(WEEK_OF_30_NOVEMBER, sixDaysFrom(WEEK_OF_30_NOVEMBER));
      planningReferences.setActivityDays(
        site.id,
        WEEK_OF_30_NOVEMBER,
        sixDaysFrom(WEEK_OF_30_NOVEMBER),
      );
      await declareDriverAbsent('2026-11-30T06:00', '2026-11-30T10:00');
      const start = new StartScheduleGeneration(
        new InMemoryScheduleGenerations(),
        adapter,
        clock,
        ids,
      );

      const generation = await start.execute({
        organizationId: ORGANIZATION_A,
        siteId: site.id,
        weekStartsOn: WEEK_OF_30_NOVEMBER,
        key: IdempotencyKey.of('jour-partiel-sans-duree'),
      });

      expect(generation.excludedEmployees).toEqual([
        { employeeId: driver.id, reason: 'ABSENCE_VALUATION_TO_DEFINE' },
      ]);
      expect(generation.problem.employees).toEqual([]);
      expect(generation.absenceValuations).toEqual([]);
    });

    it('lit l’absence du lundi suivant qui touche le créneau de nuit du dimanche', async () => {
      const { adapter, site, driver, night, defineNeeds, declareDriverAbsent } = await setUp();
      const sunday = WEEK_OF_30_NOVEMBER.add({ days: 6 });
      await defineNeeds(WEEK_OF_30_NOVEMBER, [sunday], night.id);
      const nextMonday = await declareDriverAbsent('2026-12-07T00:00', '2026-12-07T12:00');

      const planning = await adapter.read(ORGANIZATION_A, site.id, WEEK_OF_30_NOVEMBER);

      expect(planning?.absences).toEqual([
        { employeeId: driver.id, startsAt: nextMonday.startsAt, endsAt: nextMonday.endsAt },
      ]);
    });
  });

  it('ne connaît pas le site d’une autre organisation', async () => {
    const { adapter, site } = await setUp();

    expect(await adapter.read(ORGANIZATION_B, site.id, MONDAY)).toBeUndefined();
    expect(await adapter.hasSite(ORGANIZATION_B, site.id)).toBe(false);
    expect(await adapter.hasSite(ORGANIZATION_A, site.id)).toBe(true);
  });
});
