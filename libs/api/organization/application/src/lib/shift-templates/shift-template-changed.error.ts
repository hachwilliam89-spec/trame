/**
 * Le créneau a été redéfini depuis la lecture sur laquelle repose l'écriture (US-094) : la
 * modification la plus récente est gardée, et l'appelant relit le créneau avant de recommencer.
 */
export class ShiftTemplateChangedError extends Error {
  constructor() {
    super('Ce créneau a changé depuis sa lecture : rechargez-le.');
    this.name = 'ShiftTemplateChangedError';
  }
}
