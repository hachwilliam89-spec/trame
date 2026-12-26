import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { twoGaps } from '../sentences/situations';
import { decisionOptions } from './decision-options';
import { TemporaryFailure, type DecisionQuestion } from './decision-model';
import { createJevModel } from './jev-model';
import { createMistralModel } from './mistral-model';

interface ReceivedRequest {
  authorization: string | undefined;
  body: Record<string, unknown>;
}

const question: DecisionQuestion = {
  sentence: 'La livraison de samedi est annulée.',
  options: decisionOptions(twoGaps),
};
const servers: Server[] = [];

afterEach(() => {
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    server.close();
  }
});

async function readBody(request: IncomingMessage): Promise<Record<string, unknown>> {
  let text = '';
  for await (const chunk of request) text += String(chunk);
  return JSON.parse(text);
}

/** Un vrai serveur HTTP local : aucun appel ne sort du poste. */
async function startServer(status: number, responseBody: unknown, delayMs = 0) {
  const received: ReceivedRequest[] = [];
  const server = createServer(async (request, response) => {
    const { authorization } = request.headers;
    received.push({ authorization, body: await readBody(request) });
    setTimeout(() => {
      response.writeHead(status, { 'content-type': 'application/json' });
      response.end(JSON.stringify(responseBody));
    }, delayMs);
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return { received, url: `http://127.0.0.1:${port}` };
}

const jevReply = {
  model: 'jev-1.16.0',
  answers: {
    decision: {
      type: 'choice',
      choice: 'review_need:saturday-morning-forklift',
      confidence: 0.8,
      probabilities: { 'review_need:saturday-morning-forklift': 0.85, stop: 0.15 },
    },
  },
  usage: { input_tokens: 500, output_tokens: 30 },
};

function mistralReply(content: string) {
  return {
    model: 'mistral-small-2603',
    choices: [{ message: { content } }],
    usage: { prompt_tokens: 600, completion_tokens: 20 },
  };
}

describe('Jev', () => {
  it('pose un choix fermé et lit la probabilité de la réponse choisie', async () => {
    const { received, url } = await startServer(200, jevReply);
    const model = createJevModel({ apiKey: 'test-key', url, timeoutMs: 1000 });

    expect(await model.ask(question)).toEqual({
      optionId: 'review_need:saturday-morning-forklift',
      probability: 0.85,
      model: 'jev-1.16.0',
      inputTokens: 500,
      outputTokens: 30,
    });
    expect(received[0]?.authorization).toBe('Bearer test-key');
    expect(received[0]?.body).toMatchObject({
      model: 'jev-1.16.0',
      state: { phrase: question.sentence },
      questions: { decision: { type: 'choice', criteria: { stop: expect.any(String) } } },
    });
  });
});

describe('Mistral', () => {
  it('impose la liste des réponses dans le format demandé', async () => {
    const { received, url } = await startServer(200, mistralReply('{"option":"stop"}'));
    const model = createMistralModel({ apiKey: 'test-key', url, timeoutMs: 1000 });

    expect(await model.ask(question)).toMatchObject({ optionId: 'stop', probability: null });
    expect(received[0]?.body).toMatchObject({
      model: 'mistral-small-2603',
      temperature: 0,
      response_format: {
        type: 'json_schema',
        json_schema: {
          strict: true,
          schema: { properties: { option: { enum: question.options.map(({ id }) => id) } } },
        },
      },
    });
  });

  it('rend une réponse illisible comme une réponse hors de la liste', async () => {
    const { url } = await startServer(200, mistralReply('Je pense que oui'));
    const model = createMistralModel({ apiKey: 'test-key', url, timeoutMs: 1000 });

    expect((await model.ask(question)).optionId).toBe('');
  });
});

describe('pannes du fournisseur', () => {
  it.each([429, 500, 503])('considère le statut %i comme passager', async (status) => {
    const { url } = await startServer(status, {});
    const model = createJevModel({ apiKey: 'test-key', url, timeoutMs: 1000 });

    await expect(model.ask(question)).rejects.toBeInstanceOf(TemporaryFailure);
  });

  it('considère un délai dépassé comme passager', async () => {
    const { url } = await startServer(200, jevReply, 500);
    const model = createJevModel({ apiKey: 'test-key', url, timeoutMs: 50 });

    await expect(model.ask(question)).rejects.toBeInstanceOf(TemporaryFailure);
  });

  it('considère une clé refusée comme définitive, sans l’écrire dans l’erreur', async () => {
    const { url } = await startServer(401, { detail: 'Invalid key' });
    const model = createJevModel({ apiKey: 'secret-value', url, timeoutMs: 1000 });
    const failure = await model.ask(question).catch((error: unknown) => error);

    expect(failure).not.toBeInstanceOf(TemporaryFailure);
    expect(String(failure)).toContain('401');
    expect(String(failure)).not.toContain('secret-value');
  });

  it('refuse une réponse d’un autre format', async () => {
    const { url } = await startServer(200, { unexpected: true });
    const model = createJevModel({ apiKey: 'test-key', url, timeoutMs: 1000 });

    await expect(model.ask(question)).rejects.toThrow('Réponse inattendue');
  });
});
