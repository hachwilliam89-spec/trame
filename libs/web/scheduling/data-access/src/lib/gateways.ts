import type {
  DefineWeeklyCoverageRequestV1,
  WeeklyCoverageV1,
} from '@trame/shared/contracts/demand';
import type {
  PositionV1,
  RedefineShiftTemplateRequestV1,
  ShiftTemplateV1,
  SiteV1,
  SkillV1,
} from '@trame/shared/contracts/organization';
import type {
  DefineSiteRuleParametersRequestV1,
  SiteRuleParametersV1,
} from '@trame/shared/contracts/rules';
import type {
  ScheduleGenerationProgressV1,
  ScheduleGenerationV1,
  StartScheduleGenerationRequestV1,
  WeekScheduleGenerationsV1,
} from '@trame/shared/contracts/scheduling';
import type {
  AbsenceRequestV1,
  AbsenceV1,
  EmployeeAbsenceValuationV1,
  EmployeeV1,
} from '@trame/shared/contracts/staff';

/** Ce que le planning lit dans l'API ; une doublure le remplace dans les tests de la façade. */
export interface PlanningGateway {
  listSites(signal: AbortSignal): Promise<SiteV1[]>;
  site(siteId: string, signal: AbortSignal): Promise<SiteV1>;
  positions(siteId: string, signal: AbortSignal): Promise<PositionV1[]>;
  /** Compétences de l'organisation : les libellés des habilitations (US-071). */
  skills(signal: AbortSignal): Promise<SkillV1[]>;
  shiftTemplates(siteId: string, signal: AbortSignal): Promise<ShiftTemplateV1[]>;
  employees(siteId: string, signal: AbortSignal): Promise<EmployeeV1[]>;
  week(
    siteId: string,
    weekStartsOn: string,
    signal: AbortSignal,
  ): Promise<WeekScheduleGenerationsV1>;
  generation(generationId: string, signal: AbortSignal): Promise<ScheduleGenerationV1>;
  start(
    request: StartScheduleGenerationRequestV1,
    key: string,
    signal: AbortSignal,
  ): Promise<ScheduleGenerationV1>;
  follow(
    generationId: string,
    receive: (event: ScheduleGenerationProgressV1) => void,
    signal: AbortSignal,
  ): Promise<void>;
}

/** Ce que le panneau « Modifier le scénario » lit et enregistre (US-094). */
export interface ScenarioGateway {
  coverage(siteId: string, weekStartsOn: string, signal: AbortSignal): Promise<WeeklyCoverageV1>;
  defineCoverage(
    siteId: string,
    weekStartsOn: string,
    request: DefineWeeklyCoverageRequestV1,
    signal: AbortSignal,
  ): Promise<WeeklyCoverageV1>;
  ruleParameters(siteId: string, signal: AbortSignal): Promise<SiteRuleParametersV1>;
  defineRuleParameters(
    siteId: string,
    request: DefineSiteRuleParametersRequestV1,
    signal: AbortSignal,
  ): Promise<SiteRuleParametersV1>;
  /** Les absences des salariés du site qui touchent la semaine. */
  absences(siteId: string, weekStartsOn: string, signal: AbortSignal): Promise<AbsenceV1[]>;
  /** Les minutes d'absence de chaque salarié absent, retranchées de son minimum contractuel. */
  absenceValuations(
    siteId: string,
    weekStartsOn: string,
    signal: AbortSignal,
  ): Promise<EmployeeAbsenceValuationV1[]>;
  declareAbsence(
    employeeId: string,
    request: AbsenceRequestV1,
    signal: AbortSignal,
  ): Promise<AbsenceV1>;
  deleteAbsence(employeeId: string, absenceId: string, signal: AbortSignal): Promise<void>;
  shiftTemplates(siteId: string, signal: AbortSignal): Promise<ShiftTemplateV1[]>;
  redefineShiftTemplate(
    siteId: string,
    shiftTemplateId: string,
    request: RedefineShiftTemplateRequestV1,
    signal: AbortSignal,
  ): Promise<ShiftTemplateV1>;
}
