import { DemoLimitReachedError, ensureWithinQuota } from './demo-limits';

const now = Temporal.Instant.from('2026-12-24T12:00:00Z');
const minutesAgo = (minutes: number) => now.subtract({ minutes });

function refusalOf(occurrences: Temporal.Instant[], limit: number): DemoLimitReachedError {
  try {
    ensureWithinQuota(occurrences, limit, now);
  } catch (error) {
    if (error instanceof DemoLimitReachedError) {
      return error;
    }
    throw error;
  }
  throw new Error('Le quota aurait dû être refusé.');
}

describe('quota sur une heure glissante', () => {
  it('accepte tant que la limite n’est pas atteinte', () => {
    expect(() => ensureWithinQuota([], 1, now)).not.toThrow();
    expect(() => ensureWithinQuota([minutesAgo(10)], 2, now)).not.toThrow();
  });

  it('annonce le moment où le plus ancien usage sort de l’heure', () => {
    expect(refusalOf([minutesAgo(50), minutesAgo(5)], 2).retryAfterSeconds).toBe(600);
  });

  it('attend assez d’usages quand la limite a été abaissée entre-temps', () => {
    const occurrences = [minutesAgo(50), minutesAgo(40), minutesAgo(5)];

    expect(refusalOf(occurrences, 1).retryAfterSeconds).toBe(55 * 60);
  });
});
