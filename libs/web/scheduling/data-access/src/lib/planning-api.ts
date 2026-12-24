import {
  weeklyCoverageV1,
  type DefineWeeklyCoverageRequestV1,
  type WeeklyCoverageV1,
} from '@trame/shared/contracts/demand';
import {
  positionPageV1,
  shiftTemplatePageV1,
  shiftTemplateV1,
  sitePageV1,
  siteV1,
  skillPageV1,
  type PositionV1,
  type RedefineShiftTemplateRequestV1,
  type ShiftTemplateV1,
  type SiteV1,
  type SkillV1,
} from '@trame/shared/contracts/organization';
import {
  siteRuleParametersV1,
  type DefineSiteRuleParametersRequestV1,
  type SiteRuleParametersV1,
} from '@trame/shared/contracts/rules';
import {
  scheduleGenerationV1,
  weekScheduleGenerationsV1,
  type ScheduleGenerationProgressV1,
  type ScheduleGenerationV1,
  type StartScheduleGenerationRequestV1,
  type WeekScheduleGenerationsV1,
} from '@trame/shared/contracts/scheduling';
import {
  absenceV1,
  employeePageV1,
  weekAbsencesV1,
  weekAbsenceValuationsV1,
  type AbsenceRequestV1,
  type AbsenceV1,
  type EmployeeAbsenceValuationV1,
  type EmployeeV1,
} from '@trame/shared/contracts/staff';
import { type DemoRefusal, readDemoRefusal } from '@trame/web/auth/data-access';
import type * as z from 'zod';
import type { PlanningGateway, ScenarioGateway } from './gateways';
import { readScheduleGenerationProgress } from './progress-stream';

/** Taille de page maximale de l'API : douze salariés tiennent en une page, mille en dix. */
const PAGE_LIMIT = 100;

export class PlanningHttpError extends Error {
  constructor(
    readonly status: number,
    /** La limite de la démonstration qui a arrêté la requête (US-021). */
    readonly refusal?: DemoRefusal,
  ) {
    super('Planning indisponible');
  }
}

interface PageOf<Item> {
  items: Item[];
  nextCursor: string | null;
}

export class PlanningApi implements PlanningGateway, ScenarioGateway {
  constructor(
    /** Le jeton du compte ; aucun pour un visiteur, que le cookie du site identifie. */
    private readonly token: () => Promise<string | undefined>,
    private readonly basePath = '/api/v1',
    private readonly request: typeof fetch = fetch,
  ) {}

  listSites(signal: AbortSignal): Promise<SiteV1[]> {
    return this.allPages('/sites', new URLSearchParams(), sitePageV1, signal);
  }

  async site(siteId: string, signal: AbortSignal): Promise<SiteV1> {
    const response = await this.call(`/sites/${encodeURIComponent(siteId)}`, { signal });
    return siteV1.parse(await response.json());
  }

  positions(siteId: string, signal: AbortSignal): Promise<PositionV1[]> {
    const path = `/sites/${encodeURIComponent(siteId)}/positions`;
    return this.allPages(path, new URLSearchParams(), positionPageV1, signal);
  }

  skills(signal: AbortSignal): Promise<SkillV1[]> {
    return this.allPages('/skills', new URLSearchParams(), skillPageV1, signal);
  }

  shiftTemplates(siteId: string, signal: AbortSignal): Promise<ShiftTemplateV1[]> {
    const path = `/sites/${encodeURIComponent(siteId)}/shift-templates`;
    return this.allPages(path, new URLSearchParams(), shiftTemplatePageV1, signal);
  }

  employees(siteId: string, signal: AbortSignal): Promise<EmployeeV1[]> {
    return this.allPages('/employees', new URLSearchParams({ siteId }), employeePageV1, signal);
  }

  async week(
    siteId: string,
    weekStartsOn: string,
    signal: AbortSignal,
  ): Promise<WeekScheduleGenerationsV1> {
    const query = new URLSearchParams({ siteId, weekStartsOn });
    const response = await this.call(`/schedule-generations?${query.toString()}`, { signal });
    return weekScheduleGenerationsV1.parse(await response.json());
  }

  async generation(generationId: string, signal: AbortSignal): Promise<ScheduleGenerationV1> {
    const response = await this.call(this.generationPath(generationId), { signal });
    const generation = scheduleGenerationV1.parse(await response.json());
    if (generation.id !== generationId) throw new Error('Génération incohérente');
    return generation;
  }

  async start(
    request: StartScheduleGenerationRequestV1,
    key: string,
    signal: AbortSignal,
  ): Promise<ScheduleGenerationV1> {
    const response = await this.call('/schedule-generations', {
      method: 'POST',
      body: JSON.stringify(request),
      headers: { 'content-type': 'application/json', 'idempotency-key': key },
      signal,
    });
    return scheduleGenerationV1.parse(await response.json());
  }

  async follow(
    generationId: string,
    receive: (event: ScheduleGenerationProgressV1) => void,
    signal: AbortSignal,
  ): Promise<void> {
    const response = await this.call(this.generationPath(generationId) + '/events', {
      headers: { accept: 'text/event-stream' },
      signal,
    });
    // 204 : la génération était déjà finie, il n'y a rien à suivre.
    if (response.status === 204) return;
    await readScheduleGenerationProgress(response, generationId, receive);
  }

  async coverage(
    siteId: string,
    weekStartsOn: string,
    signal: AbortSignal,
  ): Promise<WeeklyCoverageV1> {
    const response = await this.call(this.coveragePath(siteId, weekStartsOn), { signal });
    return weeklyCoverageV1.parse(await response.json());
  }

  async defineCoverage(
    siteId: string,
    weekStartsOn: string,
    request: DefineWeeklyCoverageRequestV1,
    signal: AbortSignal,
  ): Promise<WeeklyCoverageV1> {
    const path = this.coveragePath(siteId, weekStartsOn);
    return weeklyCoverageV1.parse(await this.send('PUT', path, request, signal));
  }

  async ruleParameters(siteId: string, signal: AbortSignal): Promise<SiteRuleParametersV1> {
    const response = await this.call(this.ruleParametersPath(siteId), { signal });
    return siteRuleParametersV1.parse(await response.json());
  }

  async defineRuleParameters(
    siteId: string,
    request: DefineSiteRuleParametersRequestV1,
    signal: AbortSignal,
  ): Promise<SiteRuleParametersV1> {
    const path = this.ruleParametersPath(siteId);
    return siteRuleParametersV1.parse(await this.send('PUT', path, request, signal));
  }

  async absences(siteId: string, weekStartsOn: string, signal: AbortSignal): Promise<AbsenceV1[]> {
    const query = new URLSearchParams({ siteId, weekStartsOn });
    const response = await this.call(`/absences?${query.toString()}`, { signal });
    return weekAbsencesV1.parse(await response.json()).absences;
  }

  async absenceValuations(
    siteId: string,
    weekStartsOn: string,
    signal: AbortSignal,
  ): Promise<EmployeeAbsenceValuationV1[]> {
    const query = new URLSearchParams({ siteId, weekStartsOn });
    const response = await this.call(`/absence-valuations?${query.toString()}`, { signal });
    return weekAbsenceValuationsV1.parse(await response.json()).valuations;
  }

  async declareAbsence(
    employeeId: string,
    request: AbsenceRequestV1,
    signal: AbortSignal,
  ): Promise<AbsenceV1> {
    const path = this.absencesPath(employeeId);
    return absenceV1.parse(await this.send('POST', path, request, signal));
  }

  async deleteAbsence(employeeId: string, absenceId: string, signal: AbortSignal): Promise<void> {
    const path = `${this.absencesPath(employeeId)}/${encodeURIComponent(absenceId)}`;
    await this.call(path, { method: 'DELETE', signal });
  }

  async redefineShiftTemplate(
    siteId: string,
    shiftTemplateId: string,
    request: RedefineShiftTemplateRequestV1,
    signal: AbortSignal,
  ): Promise<ShiftTemplateV1> {
    const slot = encodeURIComponent(shiftTemplateId);
    const path = `/sites/${encodeURIComponent(siteId)}/shift-templates/${slot}`;
    return shiftTemplateV1.parse(await this.send('PUT', path, request, signal));
  }

  private absencesPath(employeeId: string): string {
    return `/employees/${encodeURIComponent(employeeId)}/absences`;
  }

  private coveragePath(siteId: string, weekStartsOn: string): string {
    return `/coverage-needs?${new URLSearchParams({ siteId, weekStartsOn }).toString()}`;
  }

  private ruleParametersPath(siteId: string): string {
    return `/sites/${encodeURIComponent(siteId)}/rule-parameters`;
  }

  private generationPath(generationId: string): string {
    return `/schedule-generations/${encodeURIComponent(generationId)}`;
  }

  /** Suit les curseurs jusqu'à la dernière page. */
  private async allPages<Item>(
    path: string,
    query: URLSearchParams,
    page: z.ZodType<PageOf<Item>>,
    signal: AbortSignal,
  ): Promise<Item[]> {
    const items: Item[] = [];
    let cursor: string | null = null;
    do {
      const pageQuery = new URLSearchParams(query);
      pageQuery.set('limit', String(PAGE_LIMIT));
      if (cursor !== null) pageQuery.set('cursor', cursor);
      const response = await this.call(`${path}?${pageQuery.toString()}`, { signal });
      const current = page.parse(await response.json());
      items.push(...current.items);
      cursor = current.nextCursor;
    } while (cursor !== null);
    return items;
  }

  private async send(
    method: 'POST' | 'PUT',
    path: string,
    body: unknown,
    signal: AbortSignal,
  ): Promise<unknown> {
    const response = await this.call(path, {
      method,
      body: JSON.stringify(body),
      headers: { 'content-type': 'application/json' },
      signal,
    });
    return response.json();
  }

  private async call(path: string, options: RequestInit): Promise<Response> {
    const headers = new Headers(options.headers);
    const token = await this.token();
    if (token !== undefined) headers.set('authorization', 'Bearer ' + token);
    const execute = this.request;
    const response = await execute(this.basePath + path, {
      ...options,
      headers,
      redirect: 'error',
      credentials: token === undefined ? 'same-origin' : 'omit',
      cache: 'no-store',
    });
    if (!response.ok) {
      throw new PlanningHttpError(response.status, await readDemoRefusal(response));
    }
    return response;
  }
}
