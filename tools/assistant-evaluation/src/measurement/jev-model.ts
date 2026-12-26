import { z } from 'zod';
import { INSTRUCTIONS, type DecisionModel, type ModelConnection } from './decision-model';
import { postJson } from './post-json';

/** Version à support long, figée : `jev-latest` peut changer entre deux mesures. */
const JEV_MODEL = 'jev-1.16.0';

export const JEV_URL = 'https://api.typesafe.ai/v1/systemone';

const responseSchema = z.object({
  model: z.string(),
  answers: z.object({
    decision: z.object({
      choice: z.string(),
      probabilities: z.record(z.string(), z.number()),
    }),
  }),
  usage: z.object({ input_tokens: z.number(), output_tokens: z.number() }),
});

export function createJevModel(connection: ModelConnection): DecisionModel {
  return {
    name: 'jev',
    // Tarif normal, relevé le 26 décembre 2026 ; une remise de lancement peut le réduire.
    dollarsPerMillionTokens: { input: 0.042, output: 0 },
    async ask({ sentence, options }) {
      const criteria = Object.fromEntries(options.map(({ id, description }) => [id, description]));
      const body = {
        model: JEV_MODEL,
        state: { phrase: sentence },
        questions: { decision: { type: 'choice', instructions: INSTRUCTIONS, criteria } },
      };
      const { model, answers, usage } = await postJson(connection, body, responseSchema);
      const { choice, probabilities } = answers.decision;
      return {
        optionId: choice,
        probability: probabilities[choice] ?? 0,
        model,
        inputTokens: usage.input_tokens,
        outputTokens: usage.output_tokens,
      };
    },
  };
}
