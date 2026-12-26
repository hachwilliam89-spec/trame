import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  AdjustmentCheckUnavailableError,
  InapplicableAdjustmentError,
} from '@trame/api/scheduling/application';
import type { EngineAdjustmentCheckRequestV1 } from '@trame/shared/contracts';
import { HttpAdjustmentChecker } from './http-adjustment-checker';

const CAMILLE = '0190f0a0-0000-7000-8000-000000000041';
const checkRequest: EngineAdjustmentCheckRequestV1 = {
  problem: {
    weekStartsOn: '2026-11-23',
    timeZone: 'Europe/Paris',
    shifts: [],
    employees: [],
    rules: [{ id: 'UN_SEUL_SHIFT' }],
    objective: { mode: 'STANDARD' },
  },
  assignments: [{ shiftId: 'lundi-matin', employeeId: CAMILLE }],
  adjustments: [{ removed: [{ shiftId: 'lundi-matin', employeeId: CAMILLE }], added: [] }],
};
const accepted = { verdict: 'FEASIBLE', accepted: true, violations: [], coverage: [] };

type Answer = (request: IncomingMessage, response: ServerResponse) => void;

describe('Vérification par le moteur, en HTTP', () => {
  let engine: Server;
  let answer: Answer;
  let received: { path?: string; body: string };

  beforeEach(async () => {
    received = { body: '' };
    engine = createServer((request, response) => {
      received.path = request.url;
      request.on('data', (chunk: Buffer) => (received.body += chunk.toString()));
      request.on('end', () => answer(request, response));
    });
    await new Promise<void>((resolve) => engine.listen(0, '127.0.0.1', resolve));
  });
  afterEach(async () => {
    engine.closeAllConnections();
    await new Promise((resolve) => engine.close(resolve));
  });

  function checkerOf(timeoutMilliseconds = 2_000): HttpAdjustmentChecker {
    const { port } = engine.address() as AddressInfo;
    return new HttpAdjustmentChecker({
      engineUrl: `http://127.0.0.1:${port}`,
      timeoutMilliseconds,
    });
  }
  function respond(status: number, body: unknown): Answer {
    return (_request, response) => {
      response.writeHead(status, { 'content-type': 'application/json' });
      response.end(typeof body === 'string' ? body : JSON.stringify(body));
    };
  }

  it('envoie la demande entière au moteur et rend ses verdicts', async () => {
    answer = respond(200, { checks: [accepted] });

    await expect(checkerOf().check(checkRequest)).resolves.toEqual({ checks: [accepted] });
    expect(received.path).toBe('/adjustment-checks');
    expect(JSON.parse(received.body)).toEqual(checkRequest);
  });

  it('traduit un ajustement que le moteur ne peut pas appliquer', async () => {
    answer = respond(409, { detail: 'Shift inconnu' });

    await expect(checkerOf().check(checkRequest)).rejects.toThrow(InapplicableAdjustmentError);
  });

  it.each([
    ['une erreur du moteur', 500, { detail: 'boom' }],
    ['une demande que le moteur ne sait pas lire', 422, { detail: [] }],
    ['une réponse illisible', 200, '<html>'],
    ['une réponse hors contrat', 200, { checks: [{ verdict: 'FEASIBLE' }] }],
    ['un verdict de trop', 200, { checks: [accepted, accepted] }],
  ])('est indisponible pour %s, sans verdict', async (_case, status, body) => {
    answer = respond(status, body);

    await expect(checkerOf().check(checkRequest)).rejects.toThrow(AdjustmentCheckUnavailableError);
  });

  it('est indisponible quand le moteur ne répond pas à temps', async () => {
    answer = () => undefined;

    await expect(checkerOf(50).check(checkRequest)).rejects.toThrow(
      AdjustmentCheckUnavailableError,
    );
  });

  it('est indisponible quand le moteur est arrêté', async () => {
    const checker = checkerOf();
    await new Promise((resolve) => engine.close(resolve));

    await expect(checker.check(checkRequest)).rejects.toThrow(AdjustmentCheckUnavailableError);
  });
});
