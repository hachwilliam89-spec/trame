/**
 * Les paramètres du site ont été redéfinis depuis la lecture sur laquelle repose l'écriture
 * (US-094) : la modification la plus récente est gardée, et l'appelant relit avant de recommencer.
 */
export class RuleParametersChangedError extends Error {
  constructor() {
    super('Les règles de ce site ont changé depuis leur lecture : rechargez-les.');
    this.name = 'RuleParametersChangedError';
  }
}
