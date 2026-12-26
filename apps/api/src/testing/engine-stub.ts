import type { AdjustmentCheckV1, EngineAdjustmentCheckRequestV1 } from '@trame/shared/contracts';
import { once } from 'node:events';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { json } from 'node:stream/consumers';

const ACCEPTED: AdjustmentCheckV1 = {
  verdict: 'FEASIBLE',
  accepted: true,
  violations: [],
  coverage: [],
};

/** Un moteur qui rend le verdict demandé par le test : ses règles se testent dans `apps/engine`. */
export class EngineStub {
  readonly requests: EngineAdjustmentCheckRequestV1[] = [];
  private status = 200;
  private check = ACCEPTED;

  private constructor(private readonly server: Server) {}

  static async start(): Promise<EngineStub> {
    const server = createServer();
    const engine = new EngineStub(server);
    server.on('request', (request: IncomingMessage, response) => {
      void json(request).then((body) => {
        engine.requests.push(body as EngineAdjustmentCheckRequestV1);
        response.writeHead(engine.status, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ checks: [engine.check] }));
      });
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    return engine;
  }

  get url(): string {
    return `http://127.0.0.1:${String((this.server.address() as AddressInfo).port)}`;
  }

  /** Oublie les demandes reçues et accepte de nouveau tout. */
  reset(): void {
    this.requests.length = 0;
    this.status = 200;
    this.check = ACCEPTED;
  }

  answerWith(check: Partial<AdjustmentCheckV1>): void {
    this.check = { ...ACCEPTED, ...check };
  }

  failWith(status: number): void {
    this.status = status;
  }

  async stop(): Promise<void> {
    this.server.closeAllConnections();
    this.server.close();
    await once(this.server, 'close');
  }
}
