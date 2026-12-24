import type { ScheduleGenerationV1 } from '@trame/shared/contracts/scheduling';
import { AuthenticationRequired, type WebIdentity } from '@trame/web/auth/data-access';
import { ComparisonState, comparisonGap } from './comparison-state';
import type { PlanningGateway } from './gateways';
import { PlanningHttpError } from './planning-api';

const SITE = '0190f0a0-0000-7000-8000-0000000000d1';
const OTHER_SITE = '0190f0a0-0000-7000-8000-0000000000d2';
const BEFORE_ID = '019b0a10-0000-7000-8000-0000000000a1';
const AFTER_ID = '019b0a10-0000-7000-8000-0000000000b2';
const ADDRESS = { beforeId: BEFORE_ID, afterId: AFTER_ID };
const manager: WebIdentity = { subject: 'manager-A', organizationId: 'org-A', roles: ['manager'] };
const employee: WebIdentity = {
  subject: 'employee-A',
  organizationId: 'org-A',
  roles: ['employee'],
};

/** Génération réduite à ce que la façade lit : son site et sa semaine. */
function generation(id: string, siteId = SITE, weekStartsOn = '2026-12-07'): ScheduleGenerationV1 {
  return { id, siteId, weekStartsOn } as ScheduleGenerationV1;
}

/** API simulée : chaque appel est noté dans l'ordre, pour vérifier ce qui est lu avant quoi. */
function fakeGateway() {
  const calls: string[] = [];
  return {
    calls,
    generation: vi.fn(async (id: string) => {
      calls.push(`generation ${id}`);
      return generation(id);
    }),
    site: vi.fn(async () => {
      calls.push('site');
      return { id: SITE, name: 'Entrepôt de démonstration' };
    }),
    positions: vi.fn(async () => {
      calls.push('positions');
      return [];
    }),
    skills: vi.fn(async () => {
      calls.push('skills');
      return [];
    }),
    shiftTemplates: vi.fn(async () => {
      calls.push('shiftTemplates');
      return [];
    }),
    employees: vi.fn(async () => {
      calls.push('employees');
      return [];
    }),
  };
}

describe('État d’une comparaison de deux générations (US-095)', () => {
  let gateway: ReturnType<typeof fakeGateway>;
  let state: ComparisonState;

  beforeEach(async () => {
    gateway = fakeGateway();
    state = new ComparisonState(gateway as unknown as PlanningGateway);
    await state.identify(manager);
  });

  it('lit d’abord les deux générations, vérifie leur site et leur semaine, puis le catalogue', async () => {
    await state.open(ADDRESS);

    expect(gateway.calls.slice(0, 2)).toEqual([
      `generation ${BEFORE_ID}`,
      `generation ${AFTER_ID}`,
    ]);
    expect(gateway.calls.slice(2).sort()).toEqual([
      'employees',
      'positions',
      'shiftTemplates',
      'site',
      'skills',
    ]);
    expect(gateway.site).toHaveBeenCalledWith(SITE, expect.any(AbortSignal));
    expect(state.phase()).toBe('ready');
    expect(state.generations()?.before.id).toBe(BEFORE_ID);
    expect(state.generations()?.after.id).toBe(AFTER_ID);
    expect(state.catalog()?.site.name).toBe('Entrepôt de démonstration');
  });

  it('BDD : deux semaines ou deux sites différents : refusée, sans charger le catalogue', async () => {
    gateway.generation.mockImplementation(async (id: string) =>
      generation(id, SITE, id === AFTER_ID ? '2026-12-14' : '2026-12-07'),
    );

    await state.open(ADDRESS);

    expect(state.phase()).toBe('refused');
    expect(state.generations()?.after.weekStartsOn).toBe('2026-12-14');
    expect(state.catalog()).toBeUndefined();
    expect(gateway.site).not.toHaveBeenCalled();
  });

  it('dit l’écart qui empêche la comparaison : le site d’abord, puis la semaine', () => {
    expect(comparisonGap(generation('a'), generation('b'))).toBeUndefined();
    expect(comparisonGap(generation('a'), generation('b', SITE, '2026-12-14'))).toBe('week');
    expect(comparisonGap(generation('a'), generation('b', OTHER_SITE, '2026-12-14'))).toBe('site');
  });

  it.each([[404], [403]])(
    'BDD : une génération introuvable ou inaccessible (HTTP %i) : le même état « introuvable »',
    async (status) => {
      gateway.generation.mockImplementation(async (id: string) => {
        if (id === AFTER_ID) throw new PlanningHttpError(status);
        return generation(id);
      });

      await state.open(ADDRESS);

      expect(state.phase()).toBe('missing');
      expect(state.generations()).toBeUndefined();
      expect(gateway.site).not.toHaveBeenCalled();
    },
  );

  it('passe à « session expirée » quand la connexion est perdue pendant la lecture', async () => {
    gateway.generation.mockRejectedValue(new AuthenticationRequired());

    await state.open(ADDRESS);

    expect(state.phase()).toBe('expired');
  });

  it('dit l’API indisponible, puis reprend à la nouvelle ouverture', async () => {
    gateway.generation.mockRejectedValueOnce(new PlanningHttpError(503));

    await state.open(ADDRESS);
    expect(state.phase()).toBe('unavailable');

    await state.open(ADDRESS);
    expect(state.phase()).toBe('ready');
  });

  it('refuse un employé sans rien lire, puis rouvre l’adresse pour un manager', async () => {
    const fresh = new ComparisonState(gateway as unknown as PlanningGateway);
    await fresh.identify(employee);

    await fresh.open(ADDRESS);
    expect(fresh.phase()).toBe('forbidden');
    expect(gateway.generation).not.toHaveBeenCalled();

    await fresh.identify(manager);
    expect(fresh.phase()).toBe('ready');
  });

  it('ignore la réponse tardive d’une adresse qui n’est plus demandée', async () => {
    let releaseFirst: (value: ScheduleGenerationV1) => void = () => undefined;
    gateway.generation.mockImplementationOnce(
      () =>
        new Promise<ScheduleGenerationV1>((resolve) => {
          releaseFirst = resolve;
        }),
    );
    const first = state.open(ADDRESS);

    await state.open({ beforeId: AFTER_ID, afterId: BEFORE_ID });
    releaseFirst(generation(BEFORE_ID));
    await first;

    expect(state.generations()?.before.id).toBe(AFTER_ID);
    expect(state.phase()).toBe('ready');
  });
});
