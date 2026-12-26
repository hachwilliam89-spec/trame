import { describe, expect, it } from 'vitest';
import { calibrationSentences } from '../sentences/calibration-sentences';
import type { DecisionModel, DecisionQuestion, ModelReply } from './decision-model';
import { TemporaryFailure } from './decision-model';
import { runCampaign, type CampaignEvent, type CampaignSettings } from './run-campaign';

const [firstCase, secondCase] = calibrationSentences;
if (!firstCase || !secondCase) throw new Error('Deux phrases de réglage sont nécessaires.');

const settings: CampaignSettings = {
  repetitions: 1,
  maximumCalls: 10,
  maximumDollars: 1,
  minimumProbability: 0.5,
  waitBeforeRetry: () => Promise.resolve(),
  recordEvent: () => undefined,
};

function reply(change: Partial<ModelReply> = {}): ModelReply {
  return {
    optionId: 'review_need:saturday-morning-forklift',
    probability: 0.9,
    model: 'fake-1',
    inputTokens: 1000,
    outputTokens: 0,
    ...change,
  };
}

function fakeModel(ask: (question: DecisionQuestion) => Promise<ModelReply>): DecisionModel {
  return { name: 'fake', dollarsPerMillionTokens: { input: 100, output: 0 }, ask };
}

describe('campagne de mesure', () => {
  it('note les réponses et additionne la dépense', async () => {
    const model = fakeModel(() => Promise.resolve(reply()));
    const campaign = await runCampaign([firstCase], model, settings);

    expect(campaign.scores).toMatchObject([{ total: 1, rightActionAndTarget: 1 }]);
    expect(campaign.calls).toBe(1);
    expect(campaign.dollars).toBeCloseTo(0.1);
    expect(campaign.models).toEqual(['fake-1']);
  });

  it('s’abstient sous la probabilité minimale', async () => {
    const model = fakeModel(() => Promise.resolve(reply({ probability: 0.49 })));
    const campaign = await runCampaign([firstCase], model, settings);

    expect(campaign.scores[0]).toMatchObject({ answered: 0 });
  });

  it('signale une réponse hors de la liste', async () => {
    const model = fakeModel(() => Promise.resolve(reply({ optionId: 'delete_everything' })));
    const campaign = await runCampaign([firstCase], model, settings);

    expect(campaign.scores[0]).toMatchObject({ forbidden: 1 });
  });

  it('change l’ordre des réponses à chaque répétition et compte les phrases stables', async () => {
    const firstOptions: string[] = [];
    const model = fakeModel((question) => {
      const optionId = question.options[0]?.id ?? '';
      firstOptions.push(optionId);
      return Promise.resolve(reply({ optionId }));
    });
    const campaign = await runCampaign([firstCase], model, { ...settings, repetitions: 2 });

    expect(new Set(firstOptions).size).toBe(2);
    expect(campaign.scores).toHaveLength(2);
    expect(campaign.stableSentences).toBe(0);
  });

  it('n’envoie jamais un nom connu', async () => {
    const questions: DecisionQuestion[] = [];
    const model = fakeModel((question) => {
      questions.push(question);
      return Promise.resolve(reply());
    });
    await runCampaign([{ ...firstCase, sentence: 'Fatou Diallo est absente.' }], model, settings);

    expect(questions[0]?.sentence).toBe('S01 est absente.');
    expect(JSON.stringify(questions)).not.toMatch(/Fatou|Diallo|Yanis|Morel|Inès|Fabre/);
  });

  it('retente une seule fois après une panne passagère, et compte les deux appels', async () => {
    let attempts = 0;
    const model = fakeModel(() => {
      attempts += 1;
      if (attempts === 1) return Promise.reject(new TemporaryFailure('Trop de demandes'));
      return Promise.resolve(reply());
    });

    expect((await runCampaign([firstCase], model, settings)).calls).toBe(2);
  });

  it('arrête la campagne après deux pannes, sans note partielle', async () => {
    const model = fakeModel(() => Promise.reject(new TemporaryFailure('Délai dépassé')));

    await expect(runCampaign([firstCase], model, settings)).rejects.toThrow('Délai dépassé');
  });

  it('ne retente pas un refus définitif', async () => {
    let attempts = 0;
    const model = fakeModel(() => {
      attempts += 1;
      return Promise.reject(new Error('Clé refusée'));
    });

    await expect(runCampaign([firstCase], model, settings)).rejects.toThrow('Clé refusée');
    expect(attempts).toBe(1);
  });

  it.each([
    { limit: { maximumCalls: 1 }, message: 'Plafond d’appels atteint' },
    { limit: { maximumDollars: 0.1 }, message: 'Plafond de dépense atteint' },
  ])('s’arrête avant l’appel suivant : $message', async ({ limit, message }) => {
    let attempts = 0;
    const model = fakeModel(() => {
      attempts += 1;
      return Promise.resolve(reply());
    });
    const campaign = runCampaign([firstCase, secondCase], model, { ...settings, ...limit });

    await expect(campaign).rejects.toThrow(message);
    expect(attempts).toBe(1);
  });

  it('enregistre chaque appel avant de l’envoyer, puis sa réponse', async () => {
    const events: CampaignEvent[] = [];
    const eventsBeforeEachCall: number[] = [];
    const model = fakeModel(() => {
      eventsBeforeEachCall.push(events.length);
      if (events.length > 2) return Promise.reject(new Error('Clé refusée'));
      return Promise.resolve(reply());
    });
    const recordEvent = (event: CampaignEvent) => events.push(event);
    const campaign = runCampaign([firstCase, secondCase], model, { ...settings, recordEvent });

    await expect(campaign).rejects.toThrow('Clé refusée');
    expect(eventsBeforeEachCall).toEqual([1, 3]);
    expect(events).toMatchObject([
      { type: 'call', call: 1, caseId: firstCase.id, repetition: 1 },
      { type: 'reply', call: 1, optionId: 'review_need:saturday-morning-forklift' },
      { type: 'call', call: 2, caseId: secondCase.id, repetition: 1 },
    ]);
  });
});
