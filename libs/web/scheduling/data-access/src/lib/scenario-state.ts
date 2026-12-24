import { computed, signal } from '@angular/core';
import type { WeeklyCoverageV1 } from '@trame/shared/contracts/demand';
import type { ShiftTemplateV1 } from '@trame/shared/contracts/organization';
import type { SiteRuleParametersV1 } from '@trame/shared/contracts/rules';
import type { AbsenceReasonV1, AbsenceV1 } from '@trame/shared/contracts/staff';
import { AuthenticationRequired, type WebIdentity } from '@trame/web/auth/data-access';
import {
  absenceKey,
  type AbsenceModification,
  type AbsencePeriod,
  type WeekAbsences,
} from './absence-modifications';
import type { ScenarioGateway } from './gateways';
import { PlanningHttpError } from './planning-api';
import type { PlanningAddress } from './planning-address';
import { canManagePlanning, planningAccountScope } from './planning-state';
import { SavedList } from './saved-list';
import { SavedValues } from './saved-values';
import type { ScenarioModification } from './scenario-modifications';
import {
  absencesStore,
  needsStore,
  rulesStore,
  slotsStore,
  type AbsenceChange,
  type SlotChange,
} from './scenario-stores';
import type { SlotModification } from './slot-modifications';

/** Toute donnée enregistrée que le prochain calcul lira autrement que le planning affiché. */
export type AnyModification = ScenarioModification | AbsenceModification | SlotModification;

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
  private readonly absencesState = signal<SavedList<WeekAbsences, AbsenceChange> | undefined>(
    undefined,
  );
  private readonly slotsState = signal<SavedList<ShiftTemplateV1[], SlotChange> | undefined>(
    undefined,
  );

  readonly phase = this.phaseState.asReadonly();
  /** Le nombre de personnes requis par case de la semaine (`needKey`). */
  readonly needs = this.needsState.asReadonly();
  /** La valeur, en minutes, de chaque règle réglable du site. */
  readonly rules = this.rulesState.asReadonly();
  readonly absences = this.absencesState.asReadonly();
  /** Les créneaux types du site, avec leurs horaires enregistrés. */
  readonly slots = this.slotsState.asReadonly();
  readonly saving = computed(() =>
    [this.needs(), this.rules(), this.absences(), this.slots()].some(
      (table) => table?.saving() === true,
    ),
  );

  private scope?: string;
  private canManage = false;
  private week?: PlanningAddress;
  /** Motif des absences supprimées ici : l'instantané du calcul ne le garde pas. */
  private readonly deletedReasons = new Map<string, AbsenceReasonV1>();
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
    this.deletedReasons.clear();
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
    const absent = absencesStore(this.api, siteId, weekStartsOn);
    try {
      const [coverage, parameters, absences, templates] = await Promise.all([
        this.api.coverage(siteId, weekStartsOn, operation.signal),
        this.api.ruleParameters(siteId, operation.signal),
        absent.read(operation.signal),
        this.api.shiftTemplates(siteId, operation.signal),
      ]);
      const { signal: abandoned } = operation;
      if (abandoned.aborted) return;
      const expire = () => this.clear('expired');
      const needs = needsStore(this.api, siteId, weekStartsOn);
      this.needsState.set(new SavedValues(coverage, needs, abandoned, expire));
      this.rulesState.set(
        new SavedValues(parameters, rulesStore(this.api, siteId), abandoned, expire),
      );
      this.absencesState.set(new SavedList(absences, absent, abandoned, expire));
      this.slotsState.set(
        new SavedList(templates, slotsStore(this.api, siteId), abandoned, expire),
      );
      this.phaseState.set('ready');
    } catch (error) {
      if (!operation.signal.aborted) this.clear(phaseOf(error));
    }
  }

  async declareAbsence(period: AbsencePeriod, reason: AbsenceReasonV1): Promise<boolean> {
    return (await this.absences()?.submit({ kind: 'declare', period, reason })) === true;
  }

  async deleteAbsence(absence: AbsenceV1): Promise<boolean> {
    this.deletedReasons.set(absenceKey(absence), absence.reason);
    return (await this.absences()?.submit({ kind: 'delete', absence })) === true;
  }

  /** Faux si une absence supprimée ne peut revenir qu'avec le motif « Autre ». */
  knowsReason(key: string): boolean {
    return this.deletedReasons.has(key);
  }

  /** Enregistre de nouveau la valeur du planning affiché. */
  async restore(modification: AnyModification): Promise<void> {
    switch (modification.kind) {
      case 'need':
        await this.needs()?.change(modification.key, modification.before);
        return;
      case 'rule':
        await this.rules()?.change(modification.key, modification.before);
        return;
      case 'slot':
        await this.slots()?.submit({
          shiftTemplateId: modification.key,
          hours: modification.before,
        });
        return;
      case 'absence':
        await this.restoreAbsence(modification);
    }
  }

  private async restoreAbsence(modification: AbsenceModification): Promise<void> {
    if (modification.change === 'declared') await this.deleteAbsence(modification.absence);
    if (modification.change !== 'deleted') return;
    const reason = this.deletedReasons.get(modification.key) ?? 'OTHER';
    await this.declareAbsence(modification.period, reason);
  }

  disconnect(): void {
    this.abort?.abort();
  }

  private clear(phase: ScenarioPhase): void {
    this.needsState.set(undefined);
    this.rulesState.set(undefined);
    this.absencesState.set(undefined);
    this.slotsState.set(undefined);
    this.phaseState.set(phase);
  }
}

function phaseOf(error: unknown): ScenarioPhase {
  const isExpired =
    error instanceof AuthenticationRequired ||
    (error instanceof PlanningHttpError && error.status === 401);
  return isExpired ? 'expired' : 'unavailable';
}
