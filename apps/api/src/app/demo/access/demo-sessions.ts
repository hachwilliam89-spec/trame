/** Session d'un visiteur : la seule source de son organisation. */
export interface DemoSession {
  id: string;
  organizationId: string;
  siteId: string;
  weekStartsOn: Temporal.PlainDate;
  createdAt: Temporal.Instant;
  expiresAt: Temporal.Instant;
}

/** Une autre demande a ouvert, entre-temps, la session de cette même entrée. */
export class EntryKeyAlreadyUsedError extends Error {
  constructor() {
    super('Cette entrée en démonstration a déjà ouvert une session.');
    this.name = 'EntryKeyAlreadyUsedError';
  }
}

/** Sessions enregistrées. Clés d'entrée et jetons n'y sont connus que par leur empreinte. */
export interface DemoSessions {
  findByToken(tokenHash: string): Promise<DemoSession | undefined>;
  findByEntryKey(entryKeyHash: string): Promise<DemoSession | undefined>;
  findByOrganization(organizationId: string): Promise<DemoSession | undefined>;
  /** @throws EntryKeyAlreadyUsedError si la clé d'entrée a déjà ouvert une session. */
  add(session: DemoSession, entryKeyHash: string): Promise<void>;
  findById(sessionId: string): Promise<DemoSession | undefined>;
  /** Vrai si le dernier retour au scénario initial portait cette clé. */
  wasLastResetWith(sessionId: string, resetKeyHash: string): Promise<boolean>;
  /** Rattache la session à une nouvelle organisation ; son échéance ne change pas. */
  moveTo(session: DemoSession, resetKeyHash: string): Promise<void>;
  addToken(sessionId: string, tokenHash: string): Promise<void>;
}

/** Fausse dès l'échéance exacte, que la purge soit passée ou non. */
export function isActive(session: DemoSession, now: Temporal.Instant): boolean {
  return Temporal.Instant.compare(now, session.expiresAt) < 0;
}
