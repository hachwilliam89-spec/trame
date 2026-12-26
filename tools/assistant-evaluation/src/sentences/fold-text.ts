/**
 * Minuscules sans accents, pour comparer « Après-midi » et « APRES-MIDI ». Chaque caractère en
 * donne exactement un : une position dans le résultat vaut dans le texte composé (NFC) d'origine.
 */
export function foldText(composedText: string): string {
  let folded = '';
  for (const character of composedText.split('')) {
    const withoutAccent = character.normalize('NFD').charAt(0);
    folded += withoutAccent.toLowerCase().charAt(0);
  }
  return folded;
}
