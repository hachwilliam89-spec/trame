import { z } from 'zod';
import {
  INSTRUCTIONS,
  type DecisionModel,
  type DecisionQuestion,
  type ModelConnection,
} from './decision-model';
import { parseJson, postJson } from './post-json';

/** Mistral Small 4, version datée. */
const MISTRAL_MODEL = 'mistral-small-2603';

/** Traitement dans l'Union européenne ou l'AELE, facturé 10 % de plus. */
export const MISTRAL_URL = 'https://api.eu.mistral.ai/v1/chat/completions';

const responseSchema = z.object({
  model: z.string(),
  choices: z.tuple([z.object({ message: z.object({ content: z.string() }) })]),
  usage: z.object({ prompt_tokens: z.number(), completion_tokens: z.number() }),
});

const contentSchema = z.object({ option: z.string() });

export function createMistralModel(connection: ModelConnection): DecisionModel {
  return {
    name: 'mistral',
    // Tarifs européens relevés le 26 décembre 2026.
    dollarsPerMillionTokens: { input: 0.165, output: 0.66 },
    async ask(question) {
      const body = requestBody(question);
      const { model, choices, usage } = await postJson(connection, body, responseSchema);
      const content = contentSchema.safeParse(parseJson(choices[0].message.content));
      return {
        // Un contenu illisible compte comme une réponse hors de la liste.
        optionId: content.success ? content.data.option : '',
        probability: null,
        model,
        inputTokens: usage.prompt_tokens,
        outputTokens: usage.completion_tokens,
      };
    },
  };
}

function requestBody({ sentence, options }: DecisionQuestion): unknown {
  const optionLines = options.map(({ id, description }) => `- ${id} : ${description}`);
  const optionIds = options.map(({ id }) => id);
  return {
    model: MISTRAL_MODEL,
    temperature: 0,
    max_tokens: 100,
    messages: [
      {
        role: 'system',
        content: [INSTRUCTIONS, 'Réponses possibles :', ...optionLines].join('\n'),
      },
      { role: 'user', content: JSON.stringify({ phrase: sentence }) },
    ],
    response_format: {
      type: 'json_schema',
      json_schema: {
        name: 'decision',
        strict: true,
        schema: {
          type: 'object',
          properties: { option: { type: 'string', enum: optionIds } },
          required: ['option'],
          additionalProperties: false,
        },
      },
    },
  };
}
