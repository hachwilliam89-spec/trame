import {
  type ScheduleAssignmentV1,
  type SchedulingProblemV1,
  schedulingProblemV1,
} from '@trame/shared/contracts';
import { AssistantClient } from './assistant-client';
import type { DemoTestApp, Visitor } from './demo-app';
import { askMcp, type JsonRpcResponse } from './mcp-request';

const SATURDAY = '2027-01-02';

export interface AssistedDemo {
  visitor: Visitor;
  token: string;
}

/** Des visiteurs qui ont chacun autorisé leur assistant, et les appels de ces assistants. */
export class AssistedDemos {
  constructor(private readonly demo: DemoTestApp) {}

  /** Un visiteur dont le premier calcul est encore en cours. `request` change la demande d'accès. */
  async calculating(request: Record<string, string> = {}): Promise<AssistedDemo> {
    const visitor = await this.demo.newVisitor();
    const tokens = await new AssistantClient(this.demo.app).connect(visitor.cookie, request);
    return { visitor, token: tokens.access_token };
  }

  /** Le contexte des scénarios : 50 places pourvues sur 51. */
  async calculated(request: Record<string, string> = {}): Promise<AssistedDemo> {
    const assisted = await this.calculating(request);
    await this.finishFirstCalculation(assisted.visitor);
    return assisted;
  }

  firstGeneration({ session }: Visitor) {
    return this.demo.prisma.scheduleGeneration.findFirstOrThrow({
      where: { siteId: session.siteId },
      orderBy: { createdAt: 'asc' },
    });
  }

  async finishFirstCalculation(visitor: Visitor): Promise<void> {
    const generation = await this.firstGeneration(visitor);
    const problem = schedulingProblemV1.parse(generation.problem);
    await this.demo.prisma.scheduleGeneration.update({
      where: { id: generation.id },
      data: {
        status: 'SUCCEEDED',
        outcome: {
          result: { status: 'OPTIMAL', schedule: scheduleWithOneMissingDriver(problem) },
          checkedRules: ['UN_SEUL_SHIFT'],
          solveSeconds: 0.1,
        },
        finishedAt: new Date('2026-12-24T10:00:30Z'),
      },
    });
  }

  async callTool(
    { token }: AssistedDemo,
    name: string,
    request: object = {},
  ): Promise<JsonRpcResponse> {
    const headers = { authorization: `Bearer ${token}` };
    const params = { name, arguments: request };
    const response = await askMcp(this.demo.app, headers, 'tools/call', params).expect(200);
    return response.body as JsonRpcResponse;
  }

  async read(assisted: AssistedDemo, name: string, request: object): Promise<unknown> {
    const { error, result } = await this.callTool(assisted, name, request);
    if (error !== undefined || result?.isError === true) {
      throw new Error(`${name} a échoué : ${JSON.stringify({ error, result })}`);
    }
    return result?.structuredContent;
  }
}

/** Remplit toutes les places à tour de rôle, sauf une : cariste, le samedi matin. */
export function scheduleWithOneMissingDriver(problem: SchedulingProblemV1) {
  const assignments: ScheduleAssignmentV1[] = [];
  const shortfalls: { shiftId: string; requiredCount: number; assignedCount: number }[] = [];
  for (const shift of problem.shifts) {
    const isSaturdayDriverShift = shift.date === SATURDAY && shift.requiredCount === 3;
    const assignedCount = isSaturdayDriverShift ? shift.requiredCount - 1 : shift.requiredCount;
    if (isSaturdayDriverShift) {
      shortfalls.push({ shiftId: shift.id, requiredCount: shift.requiredCount, assignedCount });
    }
    for (let place = 0; place < assignedCount; place++) {
      const employee = problem.employees[assignments.length % problem.employees.length];
      assignments.push({ shiftId: shift.id, employeeId: employee?.id ?? '' });
    }
  }
  return { assignments, shortfalls };
}
