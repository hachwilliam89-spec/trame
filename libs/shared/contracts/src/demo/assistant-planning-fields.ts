import { z } from 'zod';

/* Champs communs aux réponses qui décrivent le planning affiché à un assistant. */

export const siteInstant = z.iso.datetime({ offset: true });

/** D'où vient le planning lu, et s'il est encore à jour. */
export const planningOrigin = {
  calculatedAt: siteInstant.describe('Fin du calcul de ce planning, à l’heure du site.'),
  isFromLatestCalculation: z
    .boolean()
    .describe('Faux : un calcul plus récent est en cours ou n’a pas donné de planning.'),
  hasScenarioChanged: z
    .boolean()
    .describe(
      'Vrai : besoins, créneaux, salariés, absences ou règles ont changé depuis ce calcul. Ce planning n’en tient pas compte.',
    ),
  manualAdjustmentCount: z
    .int()
    .describe(
      'Modifications faites à la main par le visiteur après le calcul, déjà comprises ici.',
    ),
};

export const assistantShift = {
  date: z.iso.date().describe('Jour où le créneau commence.'),
  shiftTemplate: z.string().describe('Nom du créneau type.'),
  position: z.string(),
  startsAt: siteInstant,
  endsAt: siteInstant,
};

/** Un créneau désigné par ses noms, comme dans les demandes de changement. */
export const touchedShift = {
  date: assistantShift.date,
  shiftTemplate: assistantShift.shiftTemplate,
  position: assistantShift.position,
};
