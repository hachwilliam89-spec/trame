import type { SiteRuleParametersV1 } from '@trame/shared/contracts/rules';
import { AuthenticationRequired, type WebIdentity } from '@trame/web/auth/data-access';
import { PlanningHttpError, type ScenarioGateway } from './planning-api';
import { needKey } from './scenario-modifications';
import { ScenarioState } from './scenario-state';

const SITE = '0190f0a0-0000-7000-8000-0000000000d1';
const MONDAY = '2026-12-07';
const saturdayForklift = {
  date: '2026-12-12',
  shiftTemplateId: '0190f0a0-0000-7000-8000-000000000011',
  positionId: '0190f0a0-0000-7000-8000-000000000021',
};
const mondayForklift = { ...saturdayForklift, date: MONDAY };
const manager: WebIdentity = { subject: 'manager-A', organizationId: 'org-A', roles: ['manager'] };
const otherManager: WebIdentity = { ...manager, organizationId: 'org-B' };
const employee: WebIdentity = { ...manager, subject: 'employee-A', roles: ['employee'] };

const coverage = {
  siteId: SITE,
  weekStartsOn: MONDAY,
  needs: [
    { ...mondayForklift, requiredCount: 1 },
    { ...saturdayForklift, requiredCount: 3 },
  ],
  revision: 4,
  updatedAt: null,
};
const ruleMinutes = {
  REPOS_QUOTIDIEN_MIN: 660,
  DUREE_QUOTIDIENNE_MAX: 600,
  DUREE_HEBDOMADAIRE_MAX: 2880,
};
const parameters = {
  siteId: SITE,
  rules: Object.entries(ruleMinutes).map(([id, minutes]) => ({ id, minutes })),
  lockedRules: ['UN_SEUL_SHIFT'],
  revision: 0,
  updatedAt: null,
} as unknown as SiteRuleParametersV1;

function fakeGateway() {
  return {
    coverage: vi.fn<ScenarioGateway['coverage']>(async () => coverage),
    defineCoverage: vi.fn<ScenarioGateway['defineCoverage']>(async (_site, _week, request) => ({
      ...coverage,
      needs: request.needs,
      revision: request.expectedRevision + 1,
    })),
    ruleParameters: vi.fn<ScenarioGateway['ruleParameters']>(async () => parameters),
    defineRuleParameters: vi.fn<ScenarioGateway['defineRuleParameters']>(async () => parameters),
  };
}

describe('Données modifiables du scénario (US-094)', () => {
  let gateway: ReturnType<typeof fakeGateway>;
  let state: ScenarioState;

  beforeEach(async () => {
    gateway = fakeGateway();
    state = new ScenarioState(gateway);
    await state.identify(manager);
  });

  it('lit les besoins de la semaine et les règles du site', async () => {
    await state.open(SITE, MONDAY);

    expect(state.phase()).toBe('ready');
    expect(gateway.coverage).toHaveBeenCalledWith(SITE, MONDAY, expect.any(AbortSignal));
    expect(state.needs()?.saved().get(needKey(saturdayForklift))).toBe(3);
    expect(state.rules()?.saved().get('DUREE_HEBDOMADAIRE_MAX')).toBe(2880);
  });

  it('BDD : un besoin modifié est enregistré avec toute la semaine et la révision lue', async () => {
    await state.open(SITE, MONDAY);

    await state.needs()?.change(needKey(saturdayForklift), 2);

    expect(gateway.defineCoverage).toHaveBeenCalledWith(
      SITE,
      MONDAY,
      {
        expectedRevision: 4,
        needs: [
          { ...mondayForklift, requiredCount: 1 },
          { ...saturdayForklift, requiredCount: 2 },
        ],
      },
      expect.any(AbortSignal),
    );
  });

  it('BDD : une règle durcie est enregistrée avec les deux autres valeurs', async () => {
    await state.open(SITE, MONDAY);

    await state.rules()?.change('DUREE_HEBDOMADAIRE_MAX', 1800);

    expect(gateway.defineRuleParameters).toHaveBeenCalledWith(
      SITE,
      { expectedRevision: 0, values: { ...ruleMinutes, DUREE_HEBDOMADAIRE_MAX: 1800 } },
      expect.any(AbortSignal),
    );
  });

  it('attend de connaître le compte, puis ouvre la semaine demandée', async () => {
    const waiting = new ScenarioState(gateway);
    await waiting.open(SITE, MONDAY);
    expect(gateway.coverage).not.toHaveBeenCalled();

    await waiting.identify(manager);

    expect(waiting.phase()).toBe('ready');
  });

  it('isolation : un changement d’organisation vide l’état et relit pour le nouveau compte', async () => {
    await state.open(SITE, MONDAY);
    gateway.coverage.mockRejectedValueOnce(new PlanningHttpError(404));

    await state.identify(otherManager);

    expect(state.phase()).toBe('unavailable');
    expect(state.needs()).toBeUndefined();
    expect(state.rules()).toBeUndefined();
  });

  it('ne lit rien pour un employé', async () => {
    await state.identify(employee);
    await state.open(SITE, MONDAY);

    expect(gateway.coverage).not.toHaveBeenCalled();
    expect(state.phase()).toBe('idle');
  });

  it('distingue la session expirée d’une lecture impossible', async () => {
    gateway.ruleParameters.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await state.open(SITE, MONDAY);
    expect(state.phase()).toBe('unavailable');

    gateway.ruleParameters.mockRejectedValueOnce(new AuthenticationRequired());
    await state.open(SITE, MONDAY);
    expect(state.phase()).toBe('expired');
  });

  it('signale la session expirée pendant un enregistrement', async () => {
    await state.open(SITE, MONDAY);
    gateway.defineCoverage.mockRejectedValueOnce(new PlanningHttpError(401));

    await state.needs()?.change(needKey(saturdayForklift), 2);

    expect(state.phase()).toBe('expired');
  });

  it('ignore la lecture d’une semaine quittée', async () => {
    let answerFirst: (value: typeof coverage) => void = () => undefined;
    gateway.coverage.mockReturnValueOnce(
      new Promise((resolve) => {
        answerFirst = resolve;
      }),
    );
    const first = state.open(SITE, '2026-11-30');
    await state.open(SITE, MONDAY);

    answerFirst({ ...coverage, needs: [], weekStartsOn: '2026-11-30' });
    await first;

    expect(state.needs()?.source().weekStartsOn).toBe(MONDAY);
  });
});
