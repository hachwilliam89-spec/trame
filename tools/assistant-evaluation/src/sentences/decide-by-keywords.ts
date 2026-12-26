import { foldText } from './fold-text';
import type { CoverageGap, Decision, Situation } from './sentence-case';

/** Mots sans accents, choisis d'après les phrases de réglage et leurs synonymes courants. */
const RULE_WORDS = ['repos', 'regle', 'limite', 'legal', 'maximum', 'maximale', 'plafond'];
const SLOT_WORDS = [
  'decale',
  'horaire',
  'creneau',
  'plus tard',
  'plus tot',
  'commencer',
  'demarrer',
  'finir',
  'terminer',
];
const NEED_WORDS = [
  'livraison',
  'commande',
  'camion',
  'colis',
  'annul',
  'report',
  'repouss',
  'moins',
  'suffi',
  'besoin',
];

const WORDS_OF_RULE: Record<string, string[]> = {
  REPOS_QUOTIDIEN_MIN: ['repos'],
  DUREE_QUOTIDIENNE_MAX: ['par jour', 'journee', 'quotidien'],
  DUREE_HEBDOMADAIRE_MAX: ['semaine', 'hebdomadaire'],
};

/**
 * La méthode simple que Jev et Mistral doivent dépasser. Elle cherche une règle, puis un créneau,
 * puis un besoin : les mots des deux premiers sont plus précis que « moins » ou « suffit ».
 */
export function decideByKeywords(sentence: string, situation: Situation): Decision {
  const text = foldText(sentence.normalize('NFC'));
  if (containsAny(text, RULE_WORDS)) return decideRule(text, situation);
  if (containsAny(text, SLOT_WORDS)) return decideSlot(text, situation);
  if (containsAny(text, NEED_WORDS)) return decideNeed(text, situation);
  return { action: 'stop' };
}

function decideRule(text: string, { tightenedRules }: Situation): Decision {
  if (tightenedRules.length === 0) return { action: 'stop' };
  const named = tightenedRules.find(({ id }) => containsAny(text, WORDS_OF_RULE[id] ?? []));
  const rule = named ?? onlyItem(tightenedRules);
  return rule ? { action: 'relax_rule', targetId: rule.id } : { action: 'ask_clarification' };
}

function decideSlot(text: string, { gaps }: Situation): Decision {
  if (text.includes('apres-midi')) return { action: 'shift_slot', targetId: 'afternoon' };
  if (text.includes('matin')) return { action: 'shift_slot', targetId: 'morning' };
  const gap = findGap(text, gaps);
  return gap ? { action: 'shift_slot', targetId: gap.slotId } : { action: 'ask_clarification' };
}

function decideNeed(text: string, { gaps }: Situation): Decision {
  const gap = findGap(text, gaps);
  return gap ? { action: 'review_need', targetId: gap.id } : { action: 'ask_clarification' };
}

/** Le manque du jour cité, ou le seul manque de la semaine. */
function findGap(text: string, gaps: CoverageGap[]): CoverageGap | undefined {
  return gaps.find(({ day }) => text.includes(day)) ?? onlyItem(gaps);
}

function onlyItem<Item>(items: Item[]): Item | undefined {
  return items.length === 1 ? items[0] : undefined;
}

function containsAny(text: string, words: string[]): boolean {
  return words.some((word) => text.includes(word));
}
