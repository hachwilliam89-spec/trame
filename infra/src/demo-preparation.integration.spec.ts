import { type ComposeOptions, compose } from './lib/compose';
import {
  prepareDemo,
  queryDatabase,
  reserveFreePort,
  runPrisma,
  startStack,
} from './lib/dev-stack';
import { startDiagnosticProcesses } from './lib/diagnostic-processes';

const FIRST_ORGANIZATION = '019a4ac0-0000-7000-8000-0000000000d1';
const SECOND_ORGANIZATION = '019a4ac0-0000-7000-8000-0000000000d2';

interface CoverageRow {
  date: string;
  shift: string;
  position: string;
  required: number;
}

/** Qui travaille quand et où, par les noms : les identifiants diffèrent d'une copie à l'autre. */
const PLANNING_SQL = `
  SELECT employees.first_name || ' ' || employees.last_name AS employee,
         shift ->> 'startsAt' AS starts_at,
         positions.name AS position
  FROM scheduling.schedule_generations AS generation
  CROSS JOIN LATERAL jsonb_array_elements(generation.outcome #> '{result,schedule,assignments}') AS assignment
  JOIN LATERAL jsonb_array_elements(generation.problem -> 'shifts') AS shift
    ON shift ->> 'id' = assignment ->> 'shiftId'
  JOIN staff.employees ON employees.id = (assignment ->> 'employeeId')::uuid
  JOIN organization.positions ON positions.id = (shift ->> 'positionId')::uuid
  WHERE generation.id = '%ID%'
  ORDER BY starts_at, position, employee`;

describe('préparation de la démonstration, chaîne réelle (US-021)', () => {
  let stack: ComposeOptions;
  let databaseUrl: string;
  let processes: Awaited<ReturnType<typeof startDiagnosticProcesses>> | undefined;

  beforeAll(async () => {
    const databasePort = await reserveFreePort();
    const amqpPort = await reserveFreePort();
    stack = {
      projectName: 'trame-demo-' + process.pid,
      overrides: {
        POSTGRES_PORT: String(databasePort),
        RABBITMQ_PORT: String(amqpPort),
        RABBITMQ_MANAGEMENT_PORT: String(await reserveFreePort()),
      },
    };
    databaseUrl = `postgresql://trame:trame@127.0.0.1:${databasePort}/trame`;
    await startStack(stack, ['postgres', 'rabbitmq']);
    await runPrisma(['migrate', 'deploy'], databaseUrl);
    processes = await startDiagnosticProcesses({
      databaseUrl,
      amqpUrl: `amqp://trame:trame@127.0.0.1:${amqpPort}`,
    });
  });

  afterAll(async () => {
    await processes?.stop();
    await compose(['down', '--volumes'], stack);
  });

  async function initialPlanning(generationId: string): Promise<unknown[]> {
    const readStatus = async (): Promise<unknown> => {
      const sql = `SELECT status FROM scheduling.schedule_generations WHERE id = '${generationId}'`;
      return (await queryDatabase(databaseUrl, sql))[0];
    };
    await expect
      .poll(readStatus, { timeout: 60_000, interval: 250 })
      .toEqual({ status: 'SUCCEEDED' });
    return queryDatabase(databaseUrl, PLANNING_SQL.replace('%ID%', generationId));
  }

  async function coverageOf(organizationId: string): Promise<CoverageRow[]> {
    const rows = await queryDatabase(
      databaseUrl,
      `SELECT needs.date::text AS date, templates.label AS shift, positions.name AS position,
              needs.required_count AS required
       FROM demand.coverage_needs AS needs
       JOIN organization.shift_templates AS templates ON templates.id = needs.shift_template_id
       JOIN organization.positions ON positions.id = needs.position_id
       WHERE needs.organization_id = '${organizationId}'
       ORDER BY 1, 2, 3`,
    );
    return rows as CoverageRow[];
  }

  it('le moteur calcule le planning initial, le même pour une seconde organisation', async () => {
    const first = await prepareDemo(databaseUrl, FIRST_ORGANIZATION);
    const firstPlanning = await initialPlanning(first.generationId);
    const initialCoverage = await coverageOf(FIRST_ORGANIZATION);
    expect(firstPlanning).toHaveLength(50);
    expect(initialCoverage.reduce((total, need) => total + need.required, 0)).toBe(51);

    // Le premier visiteur modifie son scénario : un salarié de plus partout.
    await queryDatabase(
      databaseUrl,
      `UPDATE demand.coverage_needs SET required_count = required_count + 1
       WHERE organization_id = '${FIRST_ORGANIZATION}'`,
    );
    const modifiedCoverage = await coverageOf(FIRST_ORGANIZATION);
    const second = await prepareDemo(databaseUrl, SECOND_ORGANIZATION);

    expect(await initialPlanning(second.generationId)).toEqual(firstPlanning);
    expect(await coverageOf(SECOND_ORGANIZATION)).toEqual(initialCoverage);
    expect(await coverageOf(FIRST_ORGANIZATION)).toEqual(modifiedCoverage);
  });

  it('une demande répétée après une modification rend le calcul d’origine', async () => {
    const [before] = await queryDatabase(
      databaseUrl,
      `SELECT id FROM scheduling.schedule_generations WHERE organization_id = '${FIRST_ORGANIZATION}'`,
    );

    const repeated = await prepareDemo(databaseUrl, FIRST_ORGANIZATION);

    expect(before).toEqual({ id: repeated.generationId });
    const [count] = await queryDatabase(
      databaseUrl,
      `SELECT count(*)::int AS total FROM scheduling.schedule_generations
       WHERE organization_id = '${FIRST_ORGANIZATION}'`,
    );
    expect(count).toEqual({ total: 1 });
  });
});
