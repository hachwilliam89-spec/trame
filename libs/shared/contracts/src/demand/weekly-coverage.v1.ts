import { z } from 'zod';

/** Besoin de couverture : le nombre de personnes requises un jour, sur un créneau type et un poste. */
export const coverageNeedV1 = z.object({
  /** Jour du créneau, dans le calendrier du site (`2026-11-21`). */
  date: z.iso.date(),
  shiftTemplateId: z.uuid(),
  positionId: z.uuid(),
  requiredCount: z.int().min(1),
});

export type CoverageNeedV1 = z.infer<typeof coverageNeedV1>;

/** Besoins de couverture d'un site pour une semaine, du lundi au dimanche. */
export const weeklyCoverageV1 = z.object({
  siteId: z.uuid(),
  /** Lundi de la semaine (`2026-11-16`). */
  weekStartsOn: z.iso.date(),
  /** Triés par jour, créneau type et poste. Vide si la semaine n'a aucun besoin. */
  needs: z.array(coverageNeedV1),
  /** Révision de la semaine, à renvoyer dans `expectedRevision`. 0 : jamais définie (US-094). */
  revision: z.int().min(0),
  /** Instant de la dernière définition. `null` : aucun besoin n'a jamais été défini pour cette semaine. */
  updatedAt: z.iso.datetime().nullable(),
});

export type WeeklyCoverageV1 = z.infer<typeof weeklyCoverageV1>;

/** Paramètres de `GET /api/v1/coverage-needs` : le site et le lundi de la semaine. */
export const weeklyCoverageQueryV1 = z.object({
  siteId: z.uuid(),
  weekStartsOn: z.iso.date(),
});

export type WeeklyCoverageQueryV1 = z.infer<typeof weeklyCoverageQueryV1>;

/**
 * Corps de `PUT /api/v1/coverage-needs?siteId=…&weekStartsOn=…` (US-094) : tous les besoins de la
 * semaine, qui remplacent les précédents. En écriture, un besoin à 0 supprime la case ; la lecture
 * (`weeklyCoverageV1`) ne rend donc que des besoins positifs. `expectedRevision` est la révision
 * lue : si la semaine a changé depuis, l'écriture est refusée (409) sans rien modifier.
 */
export const defineWeeklyCoverageRequestV1 = z.strictObject({
  expectedRevision: z.int().min(0),
  needs: z
    .array(coverageNeedV1.extend({ requiredCount: z.int().min(0).max(999) }))
    // Sept jours, une vingtaine de créneaux et de postes : une borne large contre un corps démesuré.
    .max(5000),
});

export type DefineWeeklyCoverageRequestV1 = z.infer<typeof defineWeeklyCoverageRequestV1>;
