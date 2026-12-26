import { type Database, instantToDate, type Prisma } from '@trame/api/database';
import type { Clock } from '@trame/platform/clock';
import type { Adapter, AdapterPayload } from 'oidc-provider';
import { sha256Hex } from '../../access/session-token';

const GRANT = 'Grant';
const MILLISECONDS_PER_SECOND = 1000;

/**
 * Enregistrements d'une nature donnée (demande, accord, code, jeton) pour `oidc-provider`. La base
 * ne connaît que l'empreinte de leur identifiant, qui est aussi la valeur des codes et des jetons.
 */
export class PrismaAuthorizationRecords implements Adapter {
  constructor(
    private readonly database: Database,
    private readonly clock: Clock,
    private readonly kind: string,
  ) {}

  async upsert(id: string, payload: AdapterPayload, expiresIn: number): Promise<void> {
    const { jti: _identifier, ...withoutIdentifier } = payload;
    const lifetime = { milliseconds: Math.round(expiresIn * MILLISECONDS_PER_SECOND) };
    const record = {
      kind: this.kind,
      sessionId: payload.accountId ?? null,
      grantHash: payload.grantId === undefined ? null : hashOf(GRANT, payload.grantId),
      payload: withoutIdentifier as Prisma.InputJsonObject,
      expiresAt: instantToDate(this.clock.now().add(lifetime)),
    };
    const idHash = hashOf(this.kind, id);
    await this.database.client.demoAssistantAuthorization.upsert({
      where: { idHash },
      create: { idHash, ...record },
      update: record,
    });
  }

  async find(id: string): Promise<AdapterPayload | undefined> {
    const record = await this.database.client.demoAssistantAuthorization.findFirst({
      where: {
        idHash: hashOf(this.kind, id),
        expiresAt: { gt: instantToDate(this.clock.now()) },
      },
    });
    if (record === null) {
      return undefined;
    }
    const consumed = record.consumedAt === null ? {} : { consumed: true };
    return { ...(record.payload as AdapterPayload), jti: id, ...consumed };
  }

  /** Gardé jusqu'à son échéance : présenté une seconde fois, il révèle un vol possible. */
  async consume(id: string): Promise<void> {
    await this.database.client.demoAssistantAuthorization.updateMany({
      where: { idHash: hashOf(this.kind, id) },
      data: { consumedAt: instantToDate(this.clock.now()) },
    });
  }

  async destroy(id: string): Promise<void> {
    await this.database.client.demoAssistantAuthorization.deleteMany({
      where: { idHash: hashOf(this.kind, id) },
    });
  }

  async revokeByGrantId(grantId: string): Promise<void> {
    await this.database.client.demoAssistantAuthorization.deleteMany({
      where: { grantHash: hashOf(GRANT, grantId) },
    });
  }

  /** Propre aux connexions par code d'appareil, que Trame n'offre pas. */
  findByUserCode(): Promise<undefined> {
    return Promise.resolve(undefined);
  }

  /** Propre aux sessions du serveur d'autorisation, que Trame ne garde pas. */
  findByUid(): Promise<undefined> {
    return Promise.resolve(undefined);
  }
}

function hashOf(kind: string, id: string): string {
  return sha256Hex(`${kind}:${id}`);
}
