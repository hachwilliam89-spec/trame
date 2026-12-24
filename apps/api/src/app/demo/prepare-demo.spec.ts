import { InMemoryWeeklyCoverageRepository } from '@trame/api/demand/application/testing';
import {
  InMemoryPositionRepository,
  InMemoryShiftTemplateRepository,
  InMemorySiteRepository,
  InMemorySkillRepository,
} from '@trame/api/organization/application/testing';
import { InMemorySiteRuleParametersRepository } from '@trame/api/rules/application/testing';
import { InMemoryScheduleGenerations } from '@trame/api/scheduling/application/testing';
import {
  InMemoryAbsenceRepository,
  InMemoryAbsenceWeekReferenceRepository,
  InMemoryContractRepository,
  InMemoryEmployeeRepository,
  InMemoryWeekAbsencesSnapshotReader,
} from '@trame/api/staff/application/testing';
import { FixedClock } from '@trame/platform/clock';
import { IdempotencyKey } from '@trame/platform/idempotency';
import { SequentialIdGenerator } from '@trame/platform/ids';
import { assembleDemoPreparationSteps, type DemoPreparationSteps } from './demo-planning-steps';
import {
  DemoAlreadyLoadedError,
  type DemoUnitOfWork,
  fillEmptyOrganization,
} from './load-demo-warehouse';
import { PrepareDemo } from './prepare-demo';

const ORGANIZATION_A = '0190f0a0-0000-7000-8000-00000000000a';
const ORGANIZATION_B = '0190f0a0-0000-7000-8000-00000000000b';

describe('PrepareDemo (US-021)', () => {
  // Mardi 17 novembre 2026 à Paris : la semaine de démonstration commence le lundi 23.
  const clock = new FixedClock('2026-11-17T08:00:00Z');
  let generations: InMemoryScheduleGenerations;
  let steps: DemoPreparationSteps;
  let prepareDemo: PrepareDemo;

  beforeEach(() => {
    const employees = new InMemoryEmployeeRepository();
    const references = new InMemoryAbsenceWeekReferenceRepository(employees);
    const absences = new InMemoryAbsenceRepository(employees, references);
    generations = new InMemoryScheduleGenerations();
    const repositories = {
      sites: new InMemorySiteRepository(),
      skills: new InMemorySkillRepository(),
      positions: new InMemoryPositionRepository(),
      shiftTemplates: new InMemoryShiftTemplateRepository(),
      employees,
      contracts: new InMemoryContractRepository(),
      coverages: new InMemoryWeeklyCoverageRepository(),
      ruleParameters: new InMemorySiteRuleParametersRepository(),
      absenceReferences: references,
      weekAbsences: new InMemoryWeekAbsencesSnapshotReader(absences, references),
      generations,
    };
    steps = assembleDemoPreparationSteps(repositories, clock, new SequentialIdGenerator());
    const unitOfWork: DemoUnitOfWork<DemoPreparationSteps> = {
      run: (_organizationId, work) => work(steps),
    };
    prepareDemo = new PrepareDemo(unitOfWork, clock);
  });

  it('charge l’entrepôt et confie au moteur le planning du lundi suivant', async () => {
    const prepared = await prepareDemo.execute(ORGANIZATION_A);

    const generation = await generations.findById(ORGANIZATION_A, prepared.generationId);
    expect(prepared.weekStartsOn.toString()).toBe('2026-11-23');
    expect(generation).toMatchObject({ siteId: prepared.siteId, status: 'QUEUED' });
    expect(generation?.problem.weekStartsOn).toBe('2026-11-23');
    expect(generation?.problem.employees).toHaveLength(12);
    const places = generation?.problem.shifts.reduce((sum, shift) => sum + shift.requiredCount, 0);
    expect(places).toBe(51);
    expect(generations.messages()).toHaveLength(1);
  });

  it('rend le même entrepôt et le même calcul quand la demande est répétée', async () => {
    const first = await prepareDemo.execute(ORGANIZATION_A);

    await expect(prepareDemo.execute(ORGANIZATION_A)).resolves.toEqual(first);

    expect(generations.messages()).toHaveLength(1);
  });

  it('refuse une organisation dont le site n’a pas de planning initial, sans calcul', async () => {
    await steps.createSite.execute({
      organizationId: ORGANIZATION_A,
      code: 'NORD',
      name: 'Entrepôt nord',
      timeZone: 'Europe/Paris',
    });

    await expect(prepareDemo.execute(ORGANIZATION_A)).rejects.toThrow(DemoAlreadyLoadedError);

    expect(generations.messages()).toEqual([]);
  });

  it('ne prend pas une génération ordinaire pour le planning initial, même sous le même nom de clé', async () => {
    const { siteId, weekStartsOn } = await fillEmptyOrganization(steps, ORGANIZATION_A, clock);
    await steps.startScheduleGeneration.execute({
      organizationId: ORGANIZATION_A,
      siteId,
      weekStartsOn,
      // Une clé que n'importe quel client peut envoyer dans l'en-tête `Idempotency-Key`.
      key: IdempotencyKey.of('demo-initial-planning'),
    });

    await expect(prepareDemo.execute(ORGANIZATION_A)).rejects.toThrow(DemoAlreadyLoadedError);

    expect(generations.messages()).toHaveLength(1);
  });

  it('donne à chaque organisation son entrepôt et son calcul', async () => {
    const first = await prepareDemo.execute(ORGANIZATION_A);
    const second = await prepareDemo.execute(ORGANIZATION_B);

    expect(second.siteId).not.toBe(first.siteId);
    expect(second.generationId).not.toBe(first.generationId);
    expect(await generations.findById(ORGANIZATION_B, first.generationId)).toBeUndefined();
  });
});
