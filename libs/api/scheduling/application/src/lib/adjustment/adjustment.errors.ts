/** La génération n'a pas (ou pas encore) de planning : il n'y a rien à ajuster. */
export class NoScheduleToAdjustError extends Error {
  constructor() {
    super('Cette génération n’a pas de planning à ajuster.');
  }
}

/** L'ajustement ne correspond pas au planning : créneau complet, affectation absente ou inconnue. */
export class InapplicableAdjustmentError extends Error {
  constructor() {
    super('Cet ajustement ne correspond plus au planning affiché.');
  }
}

/** Sans réponse du moteur, aucun verdict n'est donné et aucune règle n'est citée. */
export class AdjustmentCheckUnavailableError extends Error {
  constructor(options?: ErrorOptions) {
    super('La vérification est indisponible pour le moment. Rien n’a été modifié.', options);
  }
}
