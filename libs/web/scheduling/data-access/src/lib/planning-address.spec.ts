import {
  forgetPlanningReturn,
  PLANNING_RETURN_KEY,
  planningReturnAddress,
  readComparisonAddress,
  readPlanningAddress,
  rememberPlanningReturn,
} from './planning-address';

const SITE = '01a1e8e7-7cc0-72a4-84fa-199455f5f690';
const BEFORE = '019b0a10-0000-7000-8000-0000000000a1';
const AFTER = '019b0a10-0000-7000-8000-0000000000b2';

function memoryStorage(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> {
  const values = new Map<string, string>();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
}

describe('adresse du planning', () => {
  it('garde un site et un lundi valides', () => {
    expect(readPlanningAddress(SITE, '2026-11-23')).toEqual({
      siteId: SITE,
      weekStartsOn: '2026-11-23',
    });
    expect(readPlanningAddress(SITE.toUpperCase(), '2026-11-23')?.siteId).toBe(SITE);
  });

  it.each([
    ['sans site', null, '2026-11-23'],
    ['sans semaine', SITE, null],
    ['un site qui n’est pas un UUID', 'demo', '2026-11-23'],
    ['une date qui n’est pas un lundi', SITE, '2026-11-24'],
    ['une date impossible', SITE, '2026-02-30'],
    ['une date mal écrite', SITE, '23/11/2026'],
  ])('refuse une adresse %s', (_case, site, week) => {
    expect(readPlanningAddress(site, week)).toBeUndefined();
  });
});

describe('retour au planning après la connexion', () => {
  it('retient le site et la semaine, puis reconstruit l’adresse interne au retour', () => {
    const storage = memoryStorage();

    rememberPlanningReturn(storage, '/planning', `?site=${SITE}&semaine=2026-11-23&autre=x`);

    expect(JSON.parse(storage.getItem(PLANNING_RETURN_KEY) ?? '')).toEqual({
      siteId: SITE,
      weekStartsOn: '2026-11-23',
    });
    expect(planningReturnAddress(storage)).toBe(`/planning?site=${SITE}&semaine=2026-11-23`);
    expect(storage.getItem(PLANNING_RETURN_KEY)).toBeNull();
  });

  it('rouvre le choix d’une semaine quand la connexion a été lancée depuis Planning', () => {
    const storage = memoryStorage();

    rememberPlanningReturn(storage, '/planning', '');

    expect(planningReturnAddress(storage)).toBe('/planning');
    expect(planningReturnAddress(storage)).toBe('/');
  });

  it('rouvre les mentions légales, lues sans compte, après une reconnexion (US-021)', () => {
    const storage = memoryStorage();

    rememberPlanningReturn(storage, '/mentions-legales', '');

    expect(planningReturnAddress(storage)).toBe('/mentions-legales');
  });

  it('rouvre le diagnostic après une reconnexion (US-021)', () => {
    const storage = memoryStorage();

    rememberPlanningReturn(storage, '/diagnostic', '');

    expect(planningReturnAddress(storage)).toBe('/diagnostic');
  });

  it('revient à l’accueil depuis une autre page ou une adresse invalide', () => {
    const storage = memoryStorage();
    storage.setItem(
      PLANNING_RETURN_KEY,
      JSON.stringify({ siteId: SITE, weekStartsOn: '2026-11-23' }),
    );

    rememberPlanningReturn(storage, '/', '');
    expect(planningReturnAddress(storage)).toBe('/');

    rememberPlanningReturn(
      storage,
      '/planning',
      '?site=https://ailleurs.example&semaine=2026-11-23',
    );
    expect(planningReturnAddress(storage)).toBe('/');
  });

  it('oublie l’adresse retenue quand elle ne vaut rien pour le compte (US-021)', () => {
    const storage = memoryStorage();
    storage.setItem(PLANNING_RETURN_KEY, '/planning');

    forgetPlanningReturn(storage);

    expect(planningReturnAddress(storage)).toBe('/');
  });

  it('ne suit jamais une valeur stockée qui n’est pas une adresse de planning valide', () => {
    const storage = memoryStorage();
    storage.setItem(
      PLANNING_RETURN_KEY,
      JSON.stringify({ siteId: '//ailleurs.example', weekStartsOn: '2026-11-23' }),
    );
    expect(planningReturnAddress(storage)).toBe('/');

    storage.setItem(PLANNING_RETURN_KEY, '{');
    expect(planningReturnAddress(storage)).toBe('/');
  });
});

describe('adresse d’une comparaison', () => {
  it('garde deux identifiants de génération, en minuscules', () => {
    expect(readComparisonAddress(BEFORE.toUpperCase(), AFTER)).toEqual({
      beforeId: BEFORE,
      afterId: AFTER,
    });
  });

  it.each([
    ['sans génération d’avant', null, AFTER],
    ['sans génération d’après', BEFORE, null],
    ['avec un identifiant qui n’est pas un UUID', 'avant', AFTER],
  ])('refuse une adresse %s', (_case, before, after) => {
    expect(readComparisonAddress(before, after)).toBeUndefined();
  });

  it('retient la comparaison demandée avant la connexion, puis la rouvre au retour', () => {
    const storage = memoryStorage();

    rememberPlanningReturn(storage, '/planning/comparaison', `?avant=${BEFORE}&apres=${AFTER}`);

    expect(planningReturnAddress(storage)).toBe(
      `/planning/comparaison?avant=${BEFORE}&apres=${AFTER}`,
    );
    expect(storage.getItem(PLANNING_RETURN_KEY)).toBeNull();
  });

  it('oublie une comparaison à l’adresse invalide, et ne suit jamais une valeur stockée douteuse', () => {
    const storage = memoryStorage();
    storage.setItem(PLANNING_RETURN_KEY, JSON.stringify({ beforeId: BEFORE, afterId: AFTER }));

    rememberPlanningReturn(storage, '/planning/comparaison', `?avant=${BEFORE}`);
    expect(planningReturnAddress(storage)).toBe('/');

    storage.setItem(
      PLANNING_RETURN_KEY,
      JSON.stringify({ beforeId: '//ailleurs.example', afterId: AFTER }),
    );
    expect(planningReturnAddress(storage)).toBe('/');
  });
});
