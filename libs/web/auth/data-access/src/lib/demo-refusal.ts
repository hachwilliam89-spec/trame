import { problemTypes } from '@trame/shared/contracts/problem-types';

/** Une limite de la démonstration : celle du visiteur, son calcul en cours, ou la capacité commune. */
export interface DemoRefusal {
  kind: 'quota' | 'in-progress' | 'capacity';
  retryAfterSeconds: number | undefined;
  /** Instant ISO 8601 où réessayer, selon l'horloge du serveur. */
  retryAt: string | undefined;
}

const KINDS = new Map<unknown, DemoRefusal['kind']>([
  [problemTypes.demoQuotaExceeded, 'quota'],
  [problemTypes.demoGenerationInProgress, 'in-progress'],
  [problemTypes.demoCapacityReached, 'capacity'],
]);

/** Le refus que porte la réponse ; rien pour une panne, ou une limite posée avant l'API. */
export async function readDemoRefusal(response: Response): Promise<DemoRefusal | undefined> {
  if (response.status !== 429 && response.status !== 503) return undefined;
  const kind = KINDS.get(await problemTypeOf(response));
  if (kind === undefined) return undefined;
  const retryAfterSeconds = positiveNumber(response.headers.get('retry-after'));
  return { kind, retryAfterSeconds, retryAt: retryInstant(response, retryAfterSeconds) };
}

/** `14:12`, dans le fuseau du navigateur. */
export function retryTimeLabel(retryAt: string): string {
  const format = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' });
  return format.format(new Date(retryAt));
}

/** Quand réessayer, après un refus dont l'API donne ou non le délai. */
export function retryLabel(failure: object): string {
  const retryAt = 'retryAt' in failure ? failure.retryAt : undefined;
  return typeof retryAt === 'string'
    ? `Réessayez à ${retryTimeLabel(retryAt)}.`
    : 'Réessayez dans quelques minutes.';
}

async function problemTypeOf(response: Response): Promise<unknown> {
  try {
    const body: unknown = await response.json();
    return typeof body === 'object' && body !== null && 'type' in body ? body.type : undefined;
  } catch {
    return undefined;
  }
}

function positiveNumber(value: string | null): number | undefined {
  const seconds = Number(value);
  return Number.isFinite(seconds) && seconds > 0 ? seconds : undefined;
}

/** L'heure du serveur vient de l'en-tête `Date` : celle du poste peut être fausse. */
function retryInstant(response: Response, seconds: number | undefined): string | undefined {
  const sentAt = Date.parse(response.headers.get('date') ?? '');
  if (seconds === undefined || Number.isNaN(sentAt)) return undefined;
  return new Date(sentAt + seconds * 1000).toISOString();
}
