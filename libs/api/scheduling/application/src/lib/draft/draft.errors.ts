import type { AdjustmentCheckV1 } from '@trame/shared/contracts';

/** Verrou optimiste : le brouillon a changé depuis la version que portait la demande. */
export class ScheduleDraftChangedError extends Error {
  constructor(readonly currentVersion: number) {
    super('Ce planning a été ajusté entre-temps. Rechargez-le pour voir la version à jour.');
  }
}

/** Au moins une règle bloquante est enfreinte : `check` porte les faits que l'écran cite. */
export class AdjustmentRefusedError extends Error {
  constructor(readonly check: AdjustmentCheckV1) {
    super('Cet ajustement enfreint au moins une règle. Rien n’a été modifié.');
  }
}

/** Les données de la semaine ont changé depuis le calcul : son instantané ne dit plus la vérité. */
export class ScenarioChangedError extends Error {
  constructor() {
    super('Le scénario a changé depuis ce calcul. Relancez le calcul avant d’ajuster le planning.');
  }
}

/** Un calcul plus récent remplace ce planning, ou va le remplacer. */
export class ScheduleSupersededError extends Error {
  constructor() {
    super(
      'Un calcul plus récent existe ou est en cours pour cette semaine. Rechargez le planning.',
    );
  }
}

/** Relancer le calcul abandonnerait des ajustements : le manager doit le confirmer. */
export class AdjustmentsWouldBeLostError extends Error {
  constructor() {
    super(
      'Relancer le calcul abandonne les ajustements faits à la main. Confirmez pour continuer.',
    );
  }
}
