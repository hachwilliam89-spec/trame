import type { Clock } from '@trame/platform/clock';
import type { IdGenerator } from '@trame/platform/ids';
import type { DemoPreparationSteps } from '../demo-planning-steps';
import type { DemoUnitOfWork } from '../load-demo-warehouse';
import { prepareOrganization } from '../prepare-demo';
import {
  type DemoSession,
  type DemoSessions,
  EntryKeyAlreadyUsedError,
  isActive,
} from './demo-sessions';
import { type DemoLimits, ensureRoomForGeneration, ensureRoomForSession } from './demo-limits';
import type { DemoCapacity } from './demo-usages';
import { issueSessionToken, sha256Hex } from './session-token';

const SESSION_DURATION = Temporal.Duration.from({ hours: 24 });

/**
 * La clé d'entrée est connue du JavaScript de la page, contrairement au cookie : elle ne permet
 * de reprendre la session que le temps de réessayer une entrée interrompue.
 */
const ENTRY_RETRY_WINDOW = Temporal.Duration.from({ minutes: 10 });

/** Ce qu'une entrée enregistre d'un bloc : l'entrepôt, son planning initial et la session. */
export interface DemoEntrySteps extends DemoPreparationSteps {
  sessions: DemoSessions;
  capacity: DemoCapacity;
}

export interface EnterDemoCommand {
  /** Propre à une tentative : la répéter rend la même démonstration. */
  entryKey: string;
  /** Jeton déjà détenu par le navigateur. */
  currentToken?: string;
}

export interface EnteredDemo {
  session: DemoSession;
  /** Absent quand le navigateur garde le jeton qu'il a déjà. */
  newToken?: string;
}

/** La tentative est trop ancienne pour être reprise : une nouvelle clé est nécessaire. */
export class EntryRetryExpiredError extends Error {
  constructor() {
    super('Cette entrée en démonstration ne peut plus être reprise. Relancez une nouvelle entrée.');
    this.name = 'EntryRetryExpiredError';
  }
}

/**
 * Entrée en démonstration sans compte. Un navigateur déjà entré retrouve sa session ; sinon, une
 * organisation neuve est préparée et rattachée à une session de 24 heures, sans prolongation.
 */
export class EnterDemo {
  constructor(
    private readonly sessions: DemoSessions,
    private readonly unitOfWork: DemoUnitOfWork<DemoEntrySteps>,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
    private readonly limits: DemoLimits,
  ) {}

  async execute({ entryKey, currentToken }: EnterDemoCommand): Promise<EnteredDemo> {
    const current = await this.activeSessionOf(currentToken);
    if (current !== undefined) {
      return { session: current };
    }
    const entryKeyHash = sha256Hex(entryKey);
    const started = await this.sessions.findByEntryKey(entryKeyHash);
    if (started !== undefined) {
      return this.resume(started);
    }
    try {
      return await this.open(entryKeyHash);
    } catch (error) {
      if (error instanceof EntryKeyAlreadyUsedError) {
        return this.resumeSimultaneous(entryKeyHash);
      }
      throw error;
    }
  }

  private async activeSessionOf(token: string | undefined): Promise<DemoSession | undefined> {
    if (token === undefined) {
      return undefined;
    }
    const session = await this.sessions.findByToken(sha256Hex(token));
    return session !== undefined && isActive(session, this.clock.now()) ? session : undefined;
  }

  /** L'entrepôt, son planning initial, la session et son jeton : tout ou rien (ADR-0038). */
  private open(entryKeyHash: string): Promise<EnteredDemo> {
    const organizationId = this.ids.next();
    return this.unitOfWork.run(organizationId, async (steps) => {
      const createdAt = this.clock.now().round('millisecond');
      const load = await steps.capacity.lockAndRead(createdAt);
      // Sous le verrou commun, une demande simultanée de la même entrée est déjà terminée.
      if ((await steps.sessions.findByEntryKey(entryKeyHash)) !== undefined) {
        throw new EntryKeyAlreadyUsedError();
      }
      ensureRoomForSession(load, this.limits);
      ensureRoomForGeneration(load, this.limits);
      const { siteId, weekStartsOn } = await prepareOrganization(steps, organizationId, this.clock);
      const session: DemoSession = {
        id: this.ids.next(),
        organizationId,
        siteId,
        weekStartsOn,
        createdAt,
        expiresAt: createdAt.add(SESSION_DURATION),
      };
      await steps.sessions.add(session, entryKeyHash);
      return this.withNewToken(steps.sessions, session);
    });
  }

  /** La demande simultanée a gagné : la nôtre est annulée en entier, et rend la même session. */
  private async resumeSimultaneous(entryKeyHash: string): Promise<EnteredDemo> {
    const winner = await this.sessions.findByEntryKey(entryKeyHash);
    if (winner === undefined) {
      throw new EntryRetryExpiredError();
    }
    return this.resume(winner);
  }

  /**
   * Le jeton précédent n'est pas connu, seule son empreinte l'est : la reprise en remet un autre.
   * Les deux restent valables, car le navigateur garde celui de la dernière réponse reçue.
   */
  private resume(session: DemoSession): Promise<EnteredDemo> {
    const retryUntil = session.createdAt.add(ENTRY_RETRY_WINDOW);
    if (Temporal.Instant.compare(this.clock.now(), retryUntil) >= 0) {
      throw new EntryRetryExpiredError();
    }
    return this.withNewToken(this.sessions, session);
  }

  private async withNewToken(sessions: DemoSessions, session: DemoSession): Promise<EnteredDemo> {
    const token = issueSessionToken();
    await sessions.addToken(session.id, token.hash);
    return { session, newToken: token.value };
  }
}
