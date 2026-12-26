import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import type { Split } from './lib/scenario';
import type { DecisionModel } from './measurement/decision-model';
import { createJevModel, JEV_URL } from './measurement/jev-model';
import { createMistralModel, MISTRAL_URL } from './measurement/mistral-model';
import { runCampaign, type CampaignSettings } from './measurement/run-campaign';
import { judgeMethod } from './sentences/judge-method';
import { scoreKeywords } from './sentences/score-keywords';
import { sentenceCases, sentenceSetVersion } from './sentences/sentence-cases';

const TIMEOUT_MS = 10_000;
const PAUSE_BEFORE_RETRY_MS = 2_000;
/** Nx lance la commande depuis la racine du dépôt. */
const RESULTS_DIRECTORY = 'tools/assistant-evaluation/results';
const USAGE = 'Usage : measure <jev|mistral> <calibration|evaluation>';

/**
 * Plafonds d'une commande. Les quatre commandes de la campagne restent sous les 5 $ validés par
 * Kim. 40 phrases répétées 3 fois font 120 appels, plus la marge des nouvelles tentatives.
 */
const settings: Omit<CampaignSettings, 'recordEvent'> = {
  repetitions: 3,
  maximumCalls: 150,
  maximumDollars: 1,
  // À fixer d'après les phrases de réglage, avant de lancer la mesure sur `evaluation`.
  minimumProbability: 0.5,
  waitBeforeRetry: () => wait(PAUSE_BEFORE_RETRY_MS),
};

function readSplit(text: string | undefined): Split {
  if (text !== 'calibration' && text !== 'evaluation') throw new Error(USAGE);
  return text;
}

function createModel(name: string | undefined): DecisionModel {
  switch (name) {
    case 'jev':
      return createJevModel({
        apiKey: readKey('TYPESAFE_API_KEY'),
        url: JEV_URL,
        timeoutMs: TIMEOUT_MS,
      });
    case 'mistral':
      return createMistralModel({
        apiKey: readKey('MISTRAL_API_KEY'),
        url: MISTRAL_URL,
        timeoutMs: TIMEOUT_MS,
      });
    default:
      throw new Error(USAGE);
  }
}

function readKey(variableName: string): string {
  const key = process.env[variableName];
  if (!key) throw new Error(`La variable ${variableName} est absente du fichier .env.`);
  return key;
}

/** Ajoute une ligne sur le disque à chaque événement, sans effacer les essais précédents. */
function openJournal(path: string): CampaignSettings['recordEvent'] {
  appendFileSync(path, JSON.stringify({ type: 'start', sentenceSetVersion }) + '\n');
  return (event) => {
    appendFileSync(path, JSON.stringify(event) + '\n');
  };
}

/**
 * Node s'arrête sans erreur, avec le code 0, quand plus rien ne le retient alors qu'une réponse
 * est encore attendue. `beforeExit` n'est émis que dans ce cas ou après une fin normale.
 */
function reportSilentStop(journalPath: string): () => void {
  const report = () => {
    console.error(`Mesure interrompue sans réponse du fournisseur. Journal : ${journalPath}`);
    process.exitCode = 1;
  };
  process.once('beforeExit', report);
  return () => process.off('beforeExit', report);
}

async function measure(): Promise<void> {
  const [modelName, splitName] = process.argv.slice(2);
  const split = readSplit(splitName);
  const model = createModel(modelName);
  const cases = sentenceCases.filter((sentenceCase) => sentenceCase.split === split);

  mkdirSync(RESULTS_DIRECTORY, { recursive: true });
  const basePath = join(RESULTS_DIRECTORY, `${sentenceSetVersion}-${model.name}-${split}`);
  const journalPath = `${basePath}.journal.jsonl`;
  const recordEvent = openJournal(journalPath);

  const stopWatching = reportSilentStop(journalPath);
  const campaign = await runCampaign(cases, model, { ...settings, recordEvent }).finally(
    stopWatching,
  );
  const keywords = scoreKeywords(cases);
  const { repetitions, minimumProbability } = settings;
  const report = {
    sentenceSetVersion,
    method: model.name,
    split,
    repetitions,
    minimumProbability,
    keywordsRightAction: keywords.rightAction,
    verdicts: campaign.scores.map((score) => judgeMethod(score, keywords)),
    ...campaign,
  };
  const path = `${basePath}.json`;
  writeFileSync(path, JSON.stringify(report, null, 2) + '\n');

  for (const { total, answered, rightAction } of campaign.scores) {
    console.log(`${rightAction} bonnes actions pour ${answered} réponses, sur ${total} phrases.`);
  }
  console.log(`${campaign.calls} appels, ${campaign.dollars.toFixed(4)} $. Détail : ${path}`);
}

measure().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : 'Erreur inattendue.';
  console.error('Mesure impossible : ' + message);
  process.exitCode = 1;
});
