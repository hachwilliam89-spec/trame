import { signal } from '@angular/core';
import type { WeeklyCoverageV1 } from '@trame/shared/contracts/demand';
import type {
  DefineSiteRuleParametersRequestV1,
  SiteRuleParametersV1,
} from '@trame/shared/contracts/rules';
import { AuthenticationRequired, type WebIdentity } from '@trame/web/auth/data-access';
import { PlanningHttpError, type ScenarioGateway } from './planning-api';
import type { PlanningAddress } from './planning-address';
import { canManagePlanning, planningAccountScope } from './planning-state';
import { SavedValues, type ScenarioValues, type ValueStore } from './saved-values';
import { needCell, needKey } from './scenario-modifications';

/** Lecture des données modifiables de la semaine. */
export type ScenarioPhase = 'idle' | 'loading' | 'ready' | 'expired' | 'unavailable';

/**
 * Les données que le panneau « Modifier le scénario » lit et enregistre (US-094). Elles sont lues
 * à part du planning : si leur lecture échoue, le planning reste affiché.
 */
export class ScenarioState {
  private readonly phaseState = signal<ScenarioPhase>('idle');
  private readonly needsState = signal<SavedValues<WeeklyCoverageV1> | undefined>(undefined);
  private readonly rulesState = signal<SavedValues<SiteRuleParametersV1> | undefined>(undefined);

  readonly phase = this.phaseState.asReadonly();
  /** Le nombre de personnes requis par case de la semaine (`needKey`). */
  readonly needs = this.needsState.asReadonly();
  /** La valeur, en minutes, de chaque règle réglable du site. */
  readonly rules = this.rulesState.asReadonly();

  private scope?: string;
  private canManage = false;
  private week?: PlanningAddress;
  private abort?: AbortController;

  constructor(private readonly api: ScenarioGateway) {}

  /** Au changement de compte : vide l'état, puis relit la semaine demandée si le compte le peut. */
  async identify(identity: WebIdentity | undefined): Promise<void> {
    const scope = planningAccountScope(identity);
    const canManage = canManagePlanning(identity);
    if (scope === this.scope && canManage === this.canManage) return;
    this.disconnect();
    this.scope = scope;
    this.canManage = canManage;
    this.clear('idle');
    const week = this.week;
    if (canManage && week !== undefined) await this.open(week.siteId, week.weekStartsOn);
  }

  /** Lit la semaine ; avant que le compte soit connu, elle est seulement retenue. */
  async open(siteId: string, weekStartsOn: string): Promise<void> {
    this.week = { siteId, weekStartsOn };
    if (!this.canManage) return;
    this.disconnect();
    const operation = new AbortController();
    this.abort = operation;
    this.clear('loading');
    try {
      const [coverage, parameters] = await Promise.all([
        this.api.coverage(siteId, weekStartsOn, operation.signal),
        this.api.ruleParameters(siteId, operation.signal),
      ]);
      if (operation.signal.aborted) return;
      const expire = () => this.clear('expired');
      this.needsState.set(
        new SavedValues(
          coverage,
          needsStore(this.api, siteId, weekStartsOn),
          operation.signal,
          expire,
        ),
      );
      this.rulesState.set(
        new SavedValues(parameters, rulesStore(this.api, siteId), operation.signal, expire),
      );
      this.phaseState.set('ready');
    } catch (error) {
      if (!operation.signal.aborted) this.clear(phaseOf(error));
    }
  }

  disconnect(): void {
    this.abort?.abort();
  }

  private clear(phase: ScenarioPhase): void {
    this.needsState.set(undefined);
    this.rulesState.set(undefined);
    this.phaseState.set(phase);
  }
}

function needsStore(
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

function rulesStore(api: ScenarioGateway, siteId: string): ValueStore<SiteRuleParametersV1> {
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

function phaseOf(error: unknown): ScenarioPhase {
  const isExpired =
    error instanceof AuthenticationRequired ||
    (error instanceof PlanningHttpError && error.status === 401);
  return isExpired ? 'expired' : 'unavailable';
}
