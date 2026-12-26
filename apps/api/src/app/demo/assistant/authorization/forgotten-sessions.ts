import type { Adapter } from 'oidc-provider';

/**
 * `oidc-provider` sait retenir un visiteur d'une autorisation à l'autre. Trame ne le veut pas :
 * chaque demande passe par la page, et concerne la démonstration ouverte à cet instant.
 */
export class ForgottenSessions implements Adapter {
  upsert(): Promise<void> {
    return Promise.resolve();
  }
  find(): Promise<undefined> {
    return Promise.resolve(undefined);
  }
  findByUid(): Promise<undefined> {
    return Promise.resolve(undefined);
  }
  findByUserCode(): Promise<undefined> {
    return Promise.resolve(undefined);
  }
  consume(): Promise<void> {
    return Promise.resolve();
  }
  destroy(): Promise<void> {
    return Promise.resolve();
  }
  revokeByGrantId(): Promise<void> {
    return Promise.resolve();
  }
}
