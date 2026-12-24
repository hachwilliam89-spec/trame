import { nextDay, overlaps, siteInstant, siteTime } from './site-time';

const PARIS = 'Europe/Paris';

describe('Heures locales du site (US-094)', () => {
  it('lit et écrit une heure du site, en hiver comme en été', () => {
    expect(siteTime('2026-12-07T05:00:00Z', PARIS)).toBe('06:00');
    expect(siteInstant('2026-12-07', '06:00', PARIS)).toBe('2026-12-07T05:00:00Z');
    expect(siteInstant('2026-07-06', '06:00', PARIS)).toBe('2026-07-06T04:00:00Z');
  });

  it('nuit du passage à l’heure d’hiver : une heure répétée désigne sa première occurrence', () => {
    expect(siteInstant('2026-10-25', '00:00', PARIS)).toBe('2026-10-24T22:00:00Z');
    expect(siteInstant('2026-10-25', '02:30', PARIS)).toBe('2026-10-25T00:30:00Z');
    expect(siteInstant('2026-10-25', '03:00', PARIS)).toBe('2026-10-25T02:00:00Z');
    expect(siteInstant('2026-10-26', '00:00', PARIS)).toBe('2026-10-25T23:00:00Z');
  });

  it('nuit du passage à l’heure d’été : une heure sautée désigne l’instant du saut', () => {
    expect(siteInstant('2026-03-29', '01:30', PARIS)).toBe('2026-03-29T00:30:00Z');
    expect(siteInstant('2026-03-29', '02:30', PARIS)).toBe('2026-03-29T01:00:00Z');
    expect(siteInstant('2026-03-30', '00:00', PARIS)).toBe('2026-03-29T22:00:00Z');
  });

  it('passe au lendemain, fin d’année comprise', () => {
    expect(nextDay('2026-12-31')).toBe('2027-01-01');
  });

  it('deux périodes qui se touchent ne se chevauchent pas', () => {
    const morning = { startsAt: '2026-12-07T06:00:00+01:00', endsAt: '2026-12-07T12:20:00Z' };
    const afternoon = { startsAt: '2026-12-07T12:20:00Z', endsAt: '2026-12-07T19:50:00Z' };

    expect(overlaps(morning, afternoon)).toBe(false);
    expect(overlaps(morning, { ...afternoon, startsAt: '2026-12-07T12:19:00Z' })).toBe(true);
  });
});
