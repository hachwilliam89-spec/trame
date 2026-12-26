import { foldText } from './fold-text';
import type { Situation } from './sentence-case';

type Employees = Situation['employees'];

/**
 * Remplace les noms connus par des repères avant tout envoi à un modèle (AGENTS.md : des ID,
 * jamais de noms). Un nom mal écrit ou inconnu de TRame n'est pas reconnu : cette protection ne
 * suffit pas pour de vraies données.
 */
export function replaceKnownNames(sentence: string, employees: Employees): string {
  const codesByName = codesOfEachName(employees);
  if (codesByName.size === 0) return sentence;

  const composed = sentence.normalize('NFC');
  let result = '';
  let position = 0;
  for (const match of foldText(composed).matchAll(knownNamesPattern(codesByName))) {
    const codes = codesByName.get(match[0]) ?? [];
    result += composed.slice(position, match.index) + codes.join(' ou ');
    position = match.index + match[0].length;
  }
  return result + composed.slice(position);
}

/** Un prénom porté par deux salariés garde leurs deux repères : TRame ne choisit pas à sa place. */
function codesOfEachName(employees: Employees): Map<string, string[]> {
  const codesByName = new Map<string, string[]>();
  for (const { code, firstName, lastName } of employees) {
    const names = [`${firstName} ${lastName}`, `${lastName} ${firstName}`, firstName, lastName];
    for (const name of names) {
      const foldedName = foldText(name.normalize('NFC'));
      const codes = codesByName.get(foldedName) ?? [];
      if (!codes.includes(code)) codesByName.set(foldedName, [...codes, code]);
    }
  }
  return codesByName;
}

/** Les noms les plus longs d'abord : « Fatou Diallo » donne un repère, pas deux. */
function knownNamesPattern(codesByName: Map<string, string[]>): RegExp {
  const names = [...codesByName.keys()].sort((left, right) => right.length - left.length);
  const alternatives = names.map(escapeForPattern).join('|');
  return new RegExp(`(?<!\\p{L})(?:${alternatives})(?!\\p{L})`, 'gu');
}

/** Un point ou une parenthèse dans un nom reste un simple caractère. */
function escapeForPattern(name: string): string {
  return name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
