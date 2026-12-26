/** Le site et la semaine que l'adresse `/planning?site=…&semaine=…` demande, après validation. */
export interface PlanningAddress {
  siteId: string;
  weekStartsOn: string;
}

/** Les deux générations que l'adresse `/planning/comparaison?avant=…&apres=…` oppose. */
export interface ComparisonAddress {
  beforeId: string;
  afterId: string;
}

/** Clé de `sessionStorage` : le planning ou la comparaison à rouvrir au retour de la connexion. */
export const PLANNING_RETURN_KEY = 'trame.retour-planning';

const PLANNING_PATH = '/planning';
/** Des pages sans paramètre, qu'une reconnexion au chargement ne doit pas faire perdre. */
const PLAIN_PATHS: readonly string[] = [PLANNING_PATH, '/diagnostic', '/mentions-legales'];
const COMPARISON_PATH = '/planning/comparaison';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONDAY = 1;

type ReturnStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** Un UUID de site et une date ISO qui tombe un lundi ; toute autre forme est refusée. */
export function readPlanningAddress(
  site: string | null,
  week: string | null,
): PlanningAddress | undefined {
  if (site === null || week === null || !UUID.test(site) || !isMonday(week)) return undefined;
  return { siteId: site.toLowerCase(), weekStartsOn: week };
}

/** Deux UUID de génération ; leur site et leur semaine sont vérifiés à la lecture (US-095). */
export function readComparisonAddress(
  before: string | null,
  after: string | null,
): ComparisonAddress | undefined {
  if (before === null || after === null || !UUID.test(before) || !UUID.test(after)) {
    return undefined;
  }
  return { beforeId: before.toLowerCase(), afterId: after.toLowerCase() };
}

/**
 * Avant la connexion : retient le choix du planning, l'adresse d'une semaine valide ou celle d'une
 * comparaison. Keycloak revient toujours sur `/oidc-callback`, qui perdrait sinon l'adresse.
 */
export function rememberPlanningReturn(
  storage: ReturnStorage,
  pathname: string,
  search: string,
): void {
  const value = returnValueOf(pathname, new URLSearchParams(search));
  if (value === undefined) {
    forgetPlanningReturn(storage);
    return;
  }
  storage.setItem(PLANNING_RETURN_KEY, value);
}

/** Avant une connexion depuis la démonstration : son adresse est introuvable pour le compte. */
export function forgetPlanningReturn(storage: ReturnStorage): void {
  storage.removeItem(PLANNING_RETURN_KEY);
}

/** Au retour de la connexion : l'adresse interne retenue, sinon l'accueil. */
export function planningReturnAddress(storage: ReturnStorage): string {
  const stored = storage.getItem(PLANNING_RETURN_KEY);
  storage.removeItem(PLANNING_RETURN_KEY);
  if (stored !== null && PLAIN_PATHS.includes(stored)) return stored;
  const value = parseStoredValue(stored);
  const comparison = comparisonAddressOf(value);
  if (comparison !== undefined) {
    const query = new URLSearchParams({ avant: comparison.beforeId, apres: comparison.afterId });
    return `${COMPARISON_PATH}?${query.toString()}`;
  }
  const planning = planningAddressOf(value);
  if (planning === undefined) return '/';
  const query = new URLSearchParams({ site: planning.siteId, semaine: planning.weekStartsOn });
  return `${PLANNING_PATH}?${query.toString()}`;
}

/** La valeur à retenir pour cette adresse ; `undefined` quand il n'y a rien à rouvrir. */
function returnValueOf(pathname: string, query: URLSearchParams): string | undefined {
  if (pathname === COMPARISON_PATH) {
    const comparison = readComparisonAddress(query.get('avant'), query.get('apres'));
    return comparison === undefined ? undefined : JSON.stringify(comparison);
  }
  const asksForWeek = pathname === PLANNING_PATH && (query.has('site') || query.has('semaine'));
  if (!asksForWeek) return PLAIN_PATHS.includes(pathname) ? pathname : undefined;
  const planning = readPlanningAddress(query.get('site'), query.get('semaine'));
  return planning === undefined ? undefined : JSON.stringify(planning);
}

function parseStoredValue(stored: string | null): Record<string, unknown> | undefined {
  if (stored === null) return undefined;
  try {
    const value: unknown = JSON.parse(stored);
    if (typeof value !== 'object' || value === null) return undefined;
    return value as Record<string, unknown>;
  } catch {
    return undefined;
  }
}

/** La valeur stockée est revalidée : elle ne sert jamais telle quelle à construire l'adresse. */
function comparisonAddressOf(
  value: Record<string, unknown> | undefined,
): ComparisonAddress | undefined {
  if (value === undefined) return undefined;
  const { beforeId, afterId } = value;
  if (typeof beforeId !== 'string' || typeof afterId !== 'string') return undefined;
  return readComparisonAddress(beforeId, afterId);
}

function planningAddressOf(
  value: Record<string, unknown> | undefined,
): PlanningAddress | undefined {
  if (value === undefined) return undefined;
  const { siteId, weekStartsOn } = value;
  if (typeof siteId !== 'string' || typeof weekStartsOn !== 'string') return undefined;
  return readPlanningAddress(siteId, weekStartsOn);
}

function isMonday(isoDate: string): boolean {
  const parts = ISO_DATE.exec(isoDate);
  if (parts === null) return false;
  const [year, month, day] = [Number(parts[1]), Number(parts[2]), Number(parts[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  // Une date impossible (30 février) est décalée par `Date.UTC` : le jour ne correspond plus.
  return (
    date.getUTCDate() === day && date.getUTCMonth() === month - 1 && date.getUTCDay() === MONDAY
  );
}
