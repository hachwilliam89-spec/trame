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
  AdjustmentCheckV1,
  AdjustmentProposalV1,
  ApplyProposalRequestV1,
  AdjustScheduleRequestV1,
  ReviseScheduleDraftRequestV1,
  ScheduleAdjustmentV1,
  ScheduleDraftV1,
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

/** Annuler, rétablir, ou revenir au planning calculé. */
export type DraftRevision = 'undo' | 'redo' | 'abandon';

/** Vérifie des ajustements à la main et enregistre ceux que le moteur accepte (US-072). */
export interface AdjustmentGateway {
  draft(generationId: string, signal: AbortSignal): Promise<ScheduleDraftV1>;
  /** Un verdict par ajustement, dans l'ordre de la demande. */
  checkAdjustments(
    generationId: string,
    adjustments: readonly ScheduleAdjustmentV1[],
    signal: AbortSignal,
  ): Promise<AdjustmentCheckV1[]>;
  adjust(
    generationId: string,
    request: AdjustScheduleRequestV1,
    signal: AbortSignal,
  ): Promise<ScheduleDraftV1>;
  reviseDraft(
    generationId: string,
    revision: DraftRevision,
    request: ReviseScheduleDraftRequestV1,
    signal: AbortSignal,
  ): Promise<ScheduleDraftV1>;
  /** Applique un changement proposé par un assistant : il devient un ajustement comme les autres. */
  applyProposal(
    generationId: string,
    proposalId: string,
    request: ApplyProposalRequestV1,
    signal: AbortSignal,
  ): Promise<ScheduleDraftV1>;
}

/** Les changements proposés par un assistant, que seule une personne applique ou refuse (#168). */
export interface ProposalGateway {
  proposals(generationId: string, signal: AbortSignal): Promise<AdjustmentProposalV1[]>;
  dismissProposal(proposalId: string, signal: AbortSignal): Promise<void>;
}
