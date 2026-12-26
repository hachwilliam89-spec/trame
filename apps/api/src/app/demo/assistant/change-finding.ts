import type { AdjustmentViolationV1, AssistantChangeCheckV1 } from '@trame/shared/contracts';
import { type AssistantCatalog, designationOf } from './assistant-catalog';

type Finding = AssistantChangeCheckV1['findings'][number];
type Measure = NonNullable<AdjustmentViolationV1['measure']>;

const MINUTES_PER_HOUR = 60;
const NO_MEASURE: Measure = { measuredMinutes: 0, limitMinutes: 0 };

/** Une règle enfreinte, sans ses créneaux : les faits du moteur, sans les recalculer. */
export function describeFinding(
  violation: AdjustmentViolationV1,
  catalog: AssistantCatalog,
): Omit<Finding, 'shifts'> {
  return {
    ruleId: violation.ruleId,
    isBlocking: violation.blocking,
    employee: designationOf(violation.employeeId, catalog.employeeReferences),
    explanation: explanationOf(violation, catalog),
    measuredMinutes: violation.measure?.measuredMinutes ?? null,
    limitMinutes: violation.measure?.limitMinutes ?? null,
  };
}

function explanationOf(violation: AdjustmentViolationV1, catalog: AssistantCatalog): string {
  const { measuredMinutes, limitMinutes } = violation.measure ?? NO_MEASURE;
  const measured = durationLabel(measuredMinutes);
  const limit = durationLabel(limitMinutes);
  switch (violation.ruleId) {
    case 'HABILITATION_REQUISE':
      return missingSkillsLabel(violation, catalog);
    case 'INDISPONIBILITE':
      return 'Absence déclarée pendant ce créneau.';
    case 'UN_SEUL_SHIFT':
      return 'Deux créneaux se chevauchent.';
    case 'REPOS_QUOTIDIEN_MIN':
      return `${measured} de repos entre deux créneaux, ${limit} au minimum.`;
    case 'DUREE_QUOTIDIENNE_MAX':
      return `${measured} de travail dans la journée, ${limit} au maximum.`;
    case 'DUREE_HEBDOMADAIRE_MAX':
      return `${measured} de travail dans la semaine, ${limit} au maximum.`;
    case 'VOLUME_CONTRACTUEL':
      return contractLabel(measuredMinutes, limitMinutes);
  }
}

/** Le moteur donne la borne franchie : le minimum ou le maximum du contrat. */
function contractLabel(measuredMinutes: number, limitMinutes: number): string {
  const bound = measuredMinutes < limitMinutes ? 'minimum' : 'maximum';
  return `${durationLabel(measuredMinutes)} dans la semaine, ${durationLabel(limitMinutes)} au ${bound} dans son contrat.`;
}

function missingSkillsLabel(
  { missingSkills }: AdjustmentViolationV1,
  { skillNames }: AssistantCatalog,
): string {
  const labels = missingSkills.map(({ skillId, expiredOn }) => {
    const skill = `« ${designationOf(skillId, skillNames)} »`;
    return expiredOn === null ? `${skill} manquante` : `${skill} expirée depuis le ${expiredOn}`;
  });
  return `Compétence ${labels.join(', ')}.`;
}

/** `9 h 10`, `11 h` ou `45 min`. */
function durationLabel(totalMinutes: number): string {
  const hours = Math.floor(totalMinutes / MINUTES_PER_HOUR);
  const minutes = totalMinutes % MINUTES_PER_HOUR;
  if (hours === 0) {
    return `${String(minutes)} min`;
  }
  return minutes === 0
    ? `${String(hours)} h`
    : `${String(hours)} h ${String(minutes).padStart(2, '0')}`;
}
