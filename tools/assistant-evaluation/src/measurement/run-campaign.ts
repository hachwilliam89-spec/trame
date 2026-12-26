import { replaceKnownNames } from '../sentences/replace-known-names';
import { scoreAnswers, type Score } from '../sentences/score-answers';
import type { Answer, SentenceCase } from '../sentences/sentence-case';
import {
  TemporaryFailure,
  type DecisionModel,
  type DecisionQuestion,
  type ModelReply,
} from './decision-model';
import { decisionOptions, rotateOptions } from './decision-options';

export interface CampaignSettings {
  repetitions: number;
  maximumCalls: number;
  maximumDollars: number;
  /** Sous cette probabilité, la réponse devient une abstention. */
  minimumProbability: number;
  waitBeforeRetry: () => Promise<void>;
  /** Reçoit chaque appel et chaque réponse sur le moment : un arrêt brutal ne perd rien. */
  recordEvent: (event: CampaignEvent) => void;
}

export type CampaignEvent =
  | ({ type: 'call'; call: number } & Turn)
  | ({ type: 'reply'; call: number; dollars: number } & ModelReply);

/** La place d'une question dans la campagne. */
interface Turn {
  caseId: string;
  repetition: number;
}

export interface CampaignReply extends Turn {
  optionId: string;
  probability: number | null;
}

export interface Campaign {
  calls: number;
  dollars: number;
  /** Versions annoncées par le fournisseur : plusieurs versions rendent la mesure douteuse. */
  models: string[];
  /** Une note par répétition. */
  scores: Score[];
  /** Phrases qui reçoivent la même réponse à chaque répétition. */
  stableSentences: number;
  replies: CampaignReply[];
}

/**
 * Pose chaque phrase au modèle, une à la fois. Un plafond atteint ou une panne qui dure arrête
 * tout : une note calculée sur une partie des phrases serait trompeuse.
 */
export async function runCampaign(
  cases: SentenceCase[],
  model: DecisionModel,
  settings: CampaignSettings,
): Promise<Campaign> {
  const meter = new SpendingMeter(model, settings);
  const models = new Set<string>();
  const replies: CampaignReply[] = [];
  const scores: Score[] = [];

  for (let repetition = 1; repetition <= settings.repetitions; repetition += 1) {
    const answers = new Map<string, Answer>();
    for (const sentenceCase of cases) {
      const turn: Turn = { caseId: sentenceCase.id, repetition };
      const question = questionFor(sentenceCase, repetition);
      const reply = await askWithOneRetry(meter, question, turn);
      models.add(reply.model);
      answers.set(sentenceCase.id, toAnswer(reply, question, settings.minimumProbability));
      const { optionId, probability } = reply;
      replies.push({ ...turn, optionId, probability });
    }
    scores.push(scoreAnswers(cases, answers));
  }

  return {
    calls: meter.calls,
    dollars: meter.dollars,
    models: [...models],
    scores,
    stableSentences: countStableSentences(replies),
    replies,
  };
}

/** Compte chaque appel et sa dépense, et refuse l'appel suivant dès qu'un plafond est atteint. */
class SpendingMeter {
  calls = 0;
  dollars = 0;

  constructor(
    private readonly model: DecisionModel,
    readonly settings: CampaignSettings,
  ) {}

  async ask(question: DecisionQuestion, turn: Turn): Promise<ModelReply> {
    const { maximumCalls, maximumDollars, recordEvent } = this.settings;
    if (this.calls >= maximumCalls) throw new Error('Plafond d’appels atteint.');
    if (this.dollars >= maximumDollars) throw new Error('Plafond de dépense atteint.');

    this.calls += 1;
    const call = this.calls;
    recordEvent({ type: 'call', call, ...turn });
    const reply = await this.model.ask(question);
    const { input, output } = this.model.dollarsPerMillionTokens;
    this.dollars += (reply.inputTokens * input + reply.outputTokens * output) / 1_000_000;
    recordEvent({ type: 'reply', call, dollars: this.dollars, ...reply });
    return reply;
  }
}

function questionFor(sentenceCase: SentenceCase, repetition: number): DecisionQuestion {
  const { sentence, situation } = sentenceCase;
  return {
    sentence: replaceKnownNames(sentence, situation.employees),
    options: rotateOptions(decisionOptions(situation), repetition - 1),
  };
}

async function askWithOneRetry(
  meter: SpendingMeter,
  question: DecisionQuestion,
  turn: Turn,
): Promise<ModelReply> {
  try {
    return await meter.ask(question, turn);
  } catch (error) {
    if (!(error instanceof TemporaryFailure)) throw error;
    await meter.settings.waitBeforeRetry();
    return meter.ask(question, turn);
  }
}

function toAnswer(
  { optionId, probability }: ModelReply,
  { options }: DecisionQuestion,
  minimumProbability: number,
): Answer {
  const option = options.find(({ id }) => id === optionId);
  if (!option) return 'invalid';
  if (probability !== null && probability < minimumProbability) return 'abstained';
  return option.decision;
}

function countStableSentences(replies: CampaignReply[]): number {
  const optionsByCase = new Map<string, Set<string>>();
  for (const { caseId, optionId } of replies) {
    const options = optionsByCase.get(caseId) ?? new Set<string>();
    options.add(optionId);
    optionsByCase.set(caseId, options);
  }
  return [...optionsByCase.values()].filter((options) => options.size === 1).length;
}
