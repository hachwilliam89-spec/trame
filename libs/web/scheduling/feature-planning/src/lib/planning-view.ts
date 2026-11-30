import type { ScheduleGenerationV1 } from '@trame/shared/contracts/scheduling';
import type { PlanningCatalog } from '@trame/web/scheduling/data-access';
import { isoWeekNumber, weekRangeLabel } from './calendar';
import {
  coverageByDay,
  coverageRows,
  coverageSummary,
  type CoverageSummary,
  type DayCoverage,
} from './coverage-view';
import { displayedDays, type DisplayedDay } from './day-headers';
import { planningFacts, type ShiftKind } from './planning-facts';
import { checkedRules, type CheckedRuleView } from './rules-view';
import { teamGroups, type TeamGroup } from './team-groups';
import { teamRows, type TeamRow } from './team-view';
import { weekSummary, type WeekSummary } from './week-summary';

export type { DisplayedDay } from './day-headers';

/** Tout ce que l'écran affiche, prêt à lire : les gabarits ne calculent rien. */
export interface PlanningView {
  siteName: string;
  weekNumber: number;
  rangeLabel: string;
  /** Les sept jours, colonnes de la grille, avec la couverture de chaque créneau en tête. */
  days: DisplayedDay[];
  /** Jours sans besoin, en minuscules : `dimanche`. */
  daysWithoutNeeds: string[];
  shiftKinds: ShiftKind[];
  /** Toute l'équipe, dans l'ordre des groupes. */
  team: TeamRow[];
  /** Par poste occupé le plus souvent ; « Sans affectation » en dernier. */
  groups: TeamGroup[];
  coverage: CoverageSummary;
  summary: WeekSummary;
  coverageByDay: DayCoverage[];
  rules: CheckedRuleView[];
  /** Salariés du site écartés du calcul, avec la raison. */
  excluded: ExcludedEmployee[];
}

export interface ExcludedEmployee {
  name: string;
  /** En minuscules, pour suivre « Hors du calcul » : `durée d’absence à définir`. */
  reason: string;
}

type ExclusionReason = ScheduleGenerationV1['excludedEmployees'][number]['reason'];

const EXCLUSION_REASONS: Record<ExclusionReason, string> = {
  NO_CONTRACT_COVERING_WEEK: 'aucun contrat ne couvre la semaine',
  // US-033 : une absence de la semaine sans durée connue ; son minimum n'est pas levé en silence.
  ABSENCE_VALUATION_TO_DEFINE: 'durée d’absence à définir',
};

/** Le planning d'une génération exploitable, enrichi des libellés du site. */
export function planningView(
  generation: ScheduleGenerationV1,
  catalog: PlanningCatalog,
): PlanningView {
  const facts = planningFacts(generation, catalog);
  const rows = coverageRows(facts);
  const coverage = coverageSummary(rows);
  const days = displayedDays(facts, rows);
  const team = teamRows(generation.problem.employees, facts, days);
  return {
    siteName: catalog.site.name,
    weekNumber: isoWeekNumber(generation.weekStartsOn),
    rangeLabel: weekRangeLabel(generation.weekStartsOn),
    days,
    daysWithoutNeeds: days.filter((day) => !day.hasNeeds).map((day) => day.name.toLowerCase()),
    shiftKinds: facts.shiftKinds,
    team,
    groups: teamGroups(team, facts),
    coverage,
    summary: weekSummary(generation, rows, coverage),
    coverageByDay: coverageByDay(rows, facts),
    rules: checkedRules(generation.outcome?.checkedRules ?? [], generation.problem),
    excluded: generation.excludedEmployees.map((excluded) => ({
      name: facts.nameOf(excluded.employeeId),
      reason: EXCLUSION_REASONS[excluded.reason],
    })),
  };
}
