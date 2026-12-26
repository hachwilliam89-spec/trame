import type { PlanningAddress, PlanningCatalog } from '@trame/web/scheduling/data-access';
import { isoWeekNumber, shiftedWeek, weekRangeLabel } from './calendar';

/** Le titre de la page, et les adresses des semaines voisines. */
export function weekHeading({ siteId, weekStartsOn }: PlanningAddress, catalog: PlanningCatalog) {
  return {
    siteName: catalog.site.name,
    weekNumber: isoWeekNumber(weekStartsOn),
    rangeLabel: weekRangeLabel(weekStartsOn),
    previousWeek: { site: siteId, semaine: shiftedWeek(weekStartsOn, -1) },
    nextWeek: { site: siteId, semaine: shiftedWeek(weekStartsOn, 1) },
  };
}
