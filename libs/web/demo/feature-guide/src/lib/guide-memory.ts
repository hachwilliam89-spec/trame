import type { Guess } from './guide-messages';
import type { Mission } from './mission';

/** Une mission commencée, telle qu'un rechargement de la page la retrouve. */
export interface MissionProgress extends Mission {
  /** Un nouvel entrepôt (retour au scénario initial, import) rend la mission caduque. */
  siteId: string;
  hasSeenGaps: boolean;
  isPanelOpen: boolean;
  guess?: Guess;
}

type GuideStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const DISMISSED_KEY = 'trame.guide.ferme';
const PROGRESS_KEY = 'trame.guide.mission';

/**
 * Ce que le navigateur retient du guide : sa fermeture, pour toutes les visites, et la mission en
 * cours, pour cet onglet. Un stockage refusé n'empêche pas de suivre le guide.
 */
export class GuideMemory {
  constructor(
    private readonly browser: GuideStorage | undefined,
    private readonly tab: GuideStorage | undefined,
  ) {}

  isDismissed(): boolean {
    return read(this.browser, DISMISSED_KEY) !== null;
  }

  setDismissed(isDismissed: boolean): void {
    write(this.browser, DISMISSED_KEY, isDismissed ? 'oui' : undefined);
  }

  progress(): MissionProgress | undefined {
    const stored = read(this.tab, PROGRESS_KEY);
    if (stored === null) return undefined;
    try {
      const value: unknown = JSON.parse(stored);
      return isProgress(value) ? value : undefined;
    } catch {
      return undefined;
    }
  }

  saveProgress(progress: MissionProgress | undefined): void {
    write(this.tab, PROGRESS_KEY, progress === undefined ? undefined : JSON.stringify(progress));
  }
}

function read(storage: GuideStorage | undefined, key: string): string | null {
  try {
    return storage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function write(storage: GuideStorage | undefined, key: string, value: string | undefined): void {
  try {
    if (value === undefined) storage?.removeItem(key);
    else storage?.setItem(key, value);
  } catch {
    // Navigation privée ou stockage plein : le guide repartira du début au prochain chargement.
  }
}

function isProgress(value: unknown): value is MissionProgress {
  if (typeof value !== 'object' || value === null) return false;
  const { siteId, employeeId, day, guess } = value as Partial<MissionProgress>;
  const hasMission = [siteId, employeeId, day].every((field) => typeof field === 'string');
  return hasMission && (guess === undefined || guess === 'yes' || guess === 'no');
}
