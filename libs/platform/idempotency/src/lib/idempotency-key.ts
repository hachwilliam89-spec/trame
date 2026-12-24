const INTERNAL_PREFIX = 'trame-interne:';

/** Une clé opaque : aucune normalisation ne doit fusionner deux demandes distinctes. */
export class IdempotencyKey {
  private constructor(readonly value: string) {}

  static of(value: unknown): IdempotencyKey {
    if (typeof value !== 'string' || !/^[\x21-\x7e]{1,128}$/.test(value)) {
      throw new InvalidIdempotencyKeyError();
    }
    if (value.startsWith(INTERNAL_PREFIX)) {
      throw new InvalidIdempotencyKeyError();
    }
    return new IdempotencyKey(value);
  }

  /** Clé réservée à un traitement interne : `of` refuse son préfixe, donc aucun client ne l'envoie. */
  static internal(name: string): IdempotencyKey {
    return new IdempotencyKey(INTERNAL_PREFIX + IdempotencyKey.of(name).value);
  }
}

export class InvalidIdempotencyKeyError extends Error {
  constructor() {
    super(
      'Idempotency-Key doit contenir de 1 à 128 caractères ASCII visibles sans espace, et ne pas commencer par « trame-interne: ».',
    );
  }
}
