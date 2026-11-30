import type { WeekDay } from './calendar';
import type { CoverageRow } from './coverage-view';
import type { PlanningFacts } from './planning-facts';

/** La couverture d'un créneau d'un jour, en tête de la colonne : `M 5/6`. */
export interface SlotCoverage {
  /** `date/shiftTemplateId` : deux créneaux aux mêmes initiales restent distincts. */
  key: string;
  code: string;
  label: string;
  assigned: number;
  required: number;
  isShort: boolean;
  /** Remplissage de la jauge, arrondi. */
  fillPercent: number;
  /** `Matin : 5 places pourvues sur 6, 1 manquante`. */
  ariaLabel: string;
}

/** Une colonne de la grille : chaque jour de la semaine, avec ou sans besoin. */
export interface DisplayedDay extends WeekDay {
  /** `Lundi 23 nov.` : le libellé du choix de la vue Jour. */
  optionLabel: string;
  hasNeeds: boolean;
  /** Dans l'ordre des créneaux de la journée ; vide pour un jour sans besoin. */
  slots: SlotCoverage[];
}

export function displayedDays(facts: PlanningFacts, rows: readonly CoverageRow[]): DisplayedDay[] {
  return facts.days.map((day) => {
    const slots = slotsOf(day, facts, rows);
    return {
      ...day,
      optionLabel: `${day.name} ${day.dayOfMonth} ${day.shortMonth}`,
      hasNeeds: slots.length > 0,
      slots,
    };
  });
}

function slotsOf(day: WeekDay, facts: PlanningFacts, rows: readonly CoverageRow[]): SlotCoverage[] {
  const slots: SlotCoverage[] = [];
  for (const kind of facts.shiftKinds) {
    const kindRows = rows.filter(
      (row) => row.date === day.date && row.shiftTemplateId === kind.shiftTemplateId,
    );
    if (kindRows.length === 0) continue;
    let assigned = 0;
    let required = 0;
    for (const row of kindRows) {
      // Une affectation au-delà du besoin ne pourvoit aucune autre place.
      assigned += Math.min(row.assigned, row.required);
      required += row.required;
    }
    slots.push(slotCoverage(`${day.date}/${kind.shiftTemplateId}`, kind, assigned, required));
  }
  return slots;
}

function slotCoverage(
  key: string,
  kind: { code: string; label: string },
  assigned: number,
  required: number,
): SlotCoverage {
  const missing = required - assigned;
  const missingLabel = missing > 0 ? `, ${missing} manquante${missing > 1 ? 's' : ''}` : '';
  const filledLabel = assigned > 1 ? `${assigned} places pourvues` : `${assigned} place pourvue`;
  return {
    key,
    code: kind.code,
    label: kind.label,
    assigned,
    required,
    isShort: missing > 0,
    fillPercent: Math.round((assigned / required) * 100),
    ariaLabel: `${kind.label} : ${filledLabel} sur ${required}${missingLabel}`,
  };
}
