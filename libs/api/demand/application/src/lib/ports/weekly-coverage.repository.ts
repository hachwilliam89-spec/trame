import type { WeeklyCoverage } from '@trame/api/demand/domain';

/** Besoins de couverture enregistrés, semaine par semaine. Chaque lecture est limitée à une organisation. */
export interface WeeklyCoverageRepository {
  /**
   * Enregistre la couverture de la semaine, à la place de celle qui existait pour ce site et
   * cette semaine, seulement si la semaine enregistrée en est toujours à la révision précédente
   * (`coverage.revision - 1`, 0 pour une semaine jamais définie). Sinon, lève
   * `WeeklyCoverageChangedError` sans rien modifier. La vérification et le remplacement sont
   * atomiques : de deux écritures fondées sur la même révision, une seule réussit.
   */
  save(coverage: WeeklyCoverage): Promise<void>;

  /** `undefined` si aucun besoin n'a jamais été défini pour ce site et cette semaine. */
  find(
    organizationId: string,
    siteId: string,
    weekStartsOn: Temporal.PlainDate,
  ): Promise<WeeklyCoverage | undefined>;
}
