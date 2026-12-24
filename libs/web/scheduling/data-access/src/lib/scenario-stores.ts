import type { WeeklyCoverageV1 } from '@trame/shared/contracts/demand';
import type { ShiftTemplateV1 } from '@trame/shared/contracts/organization';
import type {
  DefineSiteRuleParametersRequestV1,
  SiteRuleParametersV1,
} from '@trame/shared/contracts/rules';
import type { AbsenceReasonV1, AbsenceV1 } from '@trame/shared/contracts/staff';
import { absenceKey, type AbsencePeriod, type WeekAbsences } from './absence-modifications';
import type { ScenarioGateway } from './gateways';
import type { ListStore } from './saved-list';
import type { ScenarioValues, ValueStore } from './saved-values';
import { needCell, needKey } from './scenario-modifications';
import { sameHours, slotHours, type SlotHours } from './slot-modifications';

/** Une absence à déclarer ou à supprimer. */
export type AbsenceChange =
  | { kind: 'declare'; period: AbsencePeriod; reason: AbsenceReasonV1 }
  | { kind: 'delete'; absence: AbsenceV1 };

/** De nouveaux horaires pour un créneau type. */
export interface SlotChange {
  shiftTemplateId: string;
  hours: SlotHours;
}

/** Ce que chaque table du scénario lit et écrit dans l'API. */
export function needsStore(
  api: ScenarioGateway,
  siteId: string,
  weekStartsOn: string,
): ValueStore<WeeklyCoverageV1> {
  return {
    read: (signal) => api.coverage(siteId, weekStartsOn, signal),
    write: (expectedRevision, values, signal) => {
      const needs = [...values].map(([key, requiredCount]) => ({
        ...needCell(key),
        requiredCount,
      }));
      return api.defineCoverage(siteId, weekStartsOn, { expectedRevision, needs }, signal);
    },
    valuesOf: (coverage) =>
      new Map(coverage.needs.map((need) => [needKey(need), need.requiredCount])),
  };
}

export function rulesStore(api: ScenarioGateway, siteId: string): ValueStore<SiteRuleParametersV1> {
  return {
    read: (signal) => api.ruleParameters(siteId, signal),
    write: (expectedRevision, values, signal) =>
      api.defineRuleParameters(siteId, { expectedRevision, values: ruleMinutes(values) }, signal),
    valuesOf: (parameters) => new Map(parameters.rules.map((rule) => [rule.id, rule.minutes])),
  };
}

/** L'API attend les trois règles réglables, nommées. */
function ruleMinutes(values: ScenarioValues): DefineSiteRuleParametersRequestV1['values'] {
  return {
    REPOS_QUOTIDIEN_MIN: values.get('REPOS_QUOTIDIEN_MIN') ?? 0,
    DUREE_QUOTIDIENNE_MAX: values.get('DUREE_QUOTIDIENNE_MAX') ?? 0,
    DUREE_HEBDOMADAIRE_MAX: values.get('DUREE_HEBDOMADAIRE_MAX') ?? 0,
  };
}

export function absencesStore(
  api: ScenarioGateway,
  siteId: string,
  weekStartsOn: string,
): ListStore<WeekAbsences, AbsenceChange> {
  const read = async (signal: AbortSignal): Promise<WeekAbsences> => {
    const [absences, valuations] = await Promise.all([
      api.absences(siteId, weekStartsOn, signal),
      api.absenceValuations(siteId, weekStartsOn, signal),
    ]);
    return { absences, valuations };
  };
  return {
    read,
    // Chaque écriture peut changer les heures valorisées, que seule l'API calcule : tout est relu.
    apply: async (_current, change, signal) => {
      if (change.kind === 'delete') {
        await api.deleteAbsence(change.absence.employeeId, change.absence.id, signal);
      } else {
        const { employeeId, startsAt, endsAt } = change.period;
        await api.declareAbsence(employeeId, { startsAt, endsAt, reason: change.reason }, signal);
      }
      return read(signal);
    },
    isApplied: ({ absences }, change) => {
      if (change.kind === 'delete') return absences.every(({ id }) => id !== change.absence.id);
      const key = absenceKey(change.period);
      return absences.some((absence) => absenceKey(absence) === key);
    },
  };
}

export function slotsStore(
  api: ScenarioGateway,
  siteId: string,
): ListStore<ShiftTemplateV1[], SlotChange> {
  return {
    read: (signal) => api.shiftTemplates(siteId, signal),
    apply: async (templates, { shiftTemplateId, hours }, signal) => {
      const template = templates.find(({ id }) => id === shiftTemplateId);
      if (template === undefined) throw new Error('Créneau inconnu');
      const request = {
        label: template.label,
        startTime: hours.startTime,
        endTime: hours.endTime,
        break: { startTime: hours.breakStartTime, durationMinutes: hours.breakMinutes },
        expectedRevision: template.revision,
      };
      const saved = await api.redefineShiftTemplate(siteId, shiftTemplateId, request, signal);
      return templates.map((current) => (current.id === saved.id ? saved : current));
    },
    isApplied: (templates, { shiftTemplateId, hours }) => {
      const template = templates.find(({ id }) => id === shiftTemplateId);
      return template !== undefined && sameHours(slotHours(template), hours);
    },
  };
}
