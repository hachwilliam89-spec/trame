import type { ShiftTemplateV1 } from '@trame/shared/contracts/organization';
import type { SiteRuleParametersV1 } from '@trame/shared/contracts/rules';
import type { AbsenceV1, EmployeeAbsenceValuationV1 } from '@trame/shared/contracts/staff';
import { AuthenticationRequired, type WebIdentity } from '@trame/web/auth/data-access';
import { absenceKey } from './absence-modifications';
import type { ScenarioGateway } from './gateways';
import { PlanningHttpError } from './planning-api';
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

const YANIS = '0190f0a0-0000-7000-8000-000000000042';
const yanisMonday = {
  employeeId: YANIS,
  startsAt: '2026-12-06T23:00:00Z',
  endsAt: '2026-12-07T23:00:00Z',
};
const absence = {
  id: 'absence-1',
  ...yanisMonday,
  reason: 'TRAINING',
  createdAt: '2026-12-10T12:00:00.000Z',
} as AbsenceV1;
const morning = {
  id: saturdayForklift.shiftTemplateId,
  label: 'Matin',
  startTime: '06:00',
  endTime: '13:20',
  break: { startTime: '10:00', durationMinutes: 20 },
  revision: 7,
} as ShiftTemplateV1;
const morningHours = {
  startTime: '06:00',
  endTime: '13:20',
  breakStartTime: '10:00',
  breakMinutes: 20,
};

function fakeGateway() {
  let absences = [absence];
  return {
    absences: vi.fn<ScenarioGateway['absences']>(async () => absences),
    absenceValuations: vi.fn<ScenarioGateway['absenceValuations']>(async () => []),
    declareAbsence: vi.fn<ScenarioGateway['declareAbsence']>(async (employeeId, request) => {
      const declared = { ...absence, ...request, id: 'absence-2', employeeId };
      absences = [...absences, declared];
      return declared;
    }),
    deleteAbsence: vi.fn<ScenarioGateway['deleteAbsence']>(async (_employeeId, absenceId) => {
      absences = absences.filter(({ id }) => id !== absenceId);
    }),
    shiftTemplates: vi.fn<ScenarioGateway['shiftTemplates']>(async () => [morning]),
    redefineShiftTemplate: vi.fn<ScenarioGateway['redefineShiftTemplate']>(
      async (_site, _id, request) => ({ ...morning, ...request, revision: 8 }),
    ),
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

  it('BDD : déclare une absence pour le salarié et la période choisis', async () => {
    await state.open(SITE, MONDAY);
    const tuesday = {
      ...yanisMonday,
      startsAt: '2026-12-07T23:00:00Z',
      endsAt: '2026-12-08T23:00:00Z',
    };

    expect(await state.declareAbsence(tuesday, 'LEAVE')).toBe(true);

    expect(gateway.declareAbsence).toHaveBeenCalledWith(
      YANIS,
      { startsAt: tuesday.startsAt, endsAt: tuesday.endsAt, reason: 'LEAVE' },
      expect.any(AbortSignal),
    );
    expect(state.absences()?.items().absences).toHaveLength(2);
  });

  it('BDD : rétablir une absence déclarée depuis le calcul la supprime', async () => {
    await state.open(SITE, MONDAY);

    await state.restore({
      kind: 'absence',
      change: 'declared',
      key: 'absence',
      period: yanisMonday,
      absence,
    });

    expect(gateway.deleteAbsence).toHaveBeenCalledWith(YANIS, 'absence-1', expect.any(AbortSignal));
    expect(state.absences()?.items().absences).toEqual([]);
  });

  it('rétablir une absence supprimée la déclare de nouveau, avec son motif s’il est connu', async () => {
    await state.open(SITE, MONDAY);
    const deleted = { kind: 'absence', change: 'deleted', period: yanisMonday } as const;

    await state.deleteAbsence(absence);
    await state.restore({ ...deleted, key: absenceKey(yanisMonday) });
    await state.restore({ ...deleted, key: 'supprimée avant le rechargement' });

    expect(gateway.declareAbsence.mock.calls.map(([, request]) => request.reason)).toEqual([
      'TRAINING',
      'OTHER',
    ]);
  });

  it('BDD : redéfinit un créneau entier sur la révision lue, sans changer son libellé', async () => {
    await state.open(SITE, MONDAY);

    await state.slots()?.submit({
      shiftTemplateId: morning.id,
      hours: { ...morningHours, endTime: '14:20' },
    });

    expect(gateway.redefineShiftTemplate).toHaveBeenCalledWith(
      SITE,
      morning.id,
      {
        label: 'Matin',
        startTime: '06:00',
        endTime: '14:20',
        break: { startTime: '10:00', durationMinutes: 20 },
        expectedRevision: 7,
      },
      expect.any(AbortSignal),
    );
    expect(state.slots()?.items()[0]).toMatchObject({ endTime: '14:20', revision: 8 });
  });

  it('BDD : rétablir des horaires renvoie ceux du planning affiché', async () => {
    await state.open(SITE, MONDAY);
    const after = { ...morningHours, endTime: '14:20' };

    await state.restore({ kind: 'slot', key: morning.id, before: morningHours, after });

    const [, , request] = gateway.redefineShiftTemplate.mock.calls[0] ?? [];
    expect(request?.endTime).toBe('13:20');
  });

  it('dit qu’un enregistrement est en cours, quelle que soit la donnée', async () => {
    await state.open(SITE, MONDAY);

    const saving = state.deleteAbsence(absence);

    expect(state.saving()).toBe(true);
    await saving;
    expect(state.saving()).toBe(false);
  });

  it('oublie le motif d’une absence supprimée quand le compte change', async () => {
    await state.open(SITE, MONDAY);
    await state.deleteAbsence(absence);

    await state.identify({ subject: 'other', organizationId: 'org-B', roles: ['manager'] });
    const key = absenceKey(yanisMonday);
    await state.restore({ kind: 'absence', change: 'deleted', key, period: yanisMonday });

    expect(gateway.declareAbsence.mock.calls[0]?.[1].reason).toBe('OTHER');
  });

  it('relit les heures valorisées après une déclaration, avec la liste', async () => {
    await state.open(SITE, MONDAY);
    const valuation = { employeeId: YANIS, absenceMinutes: 420 } as EmployeeAbsenceValuationV1;
    gateway.absenceValuations.mockResolvedValue([valuation]);

    await state.declareAbsence({ ...yanisMonday, endsAt: '2026-12-08T23:00:00Z' }, 'LEAVE');

    expect(state.absences()?.items().valuations).toEqual([valuation]);
  });

  it('sait si le motif d’une absence supprimée est encore connu', async () => {
    await state.open(SITE, MONDAY);
    expect(state.knowsReason(absenceKey(yanisMonday))).toBe(false);

    await state.deleteAbsence(absence);

    expect(state.knowsReason(absenceKey(yanisMonday))).toBe(true);
  });
});
