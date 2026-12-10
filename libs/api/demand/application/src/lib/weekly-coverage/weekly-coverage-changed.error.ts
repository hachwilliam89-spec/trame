/**
 * La semaine a été redéfinie depuis la lecture sur laquelle repose l'écriture (US-094) : la
 * modification la plus récente est gardée, et l'appelant relit la semaine avant de recommencer.
 */
export class WeeklyCoverageChangedError extends Error {
  constructor() {
    super('Les besoins de cette semaine ont changé depuis leur lecture : rechargez-les.');
    this.name = 'WeeklyCoverageChangedError';
  }
}
