import type { Actor, ActorResolver } from '@trame/platform/auth';
import { FixedClock } from '@trame/platform/clock';
import type { Request } from 'express';
import { accountOrVisitorResolver, demoVisitorResolver } from './demo-actor-resolver';
import { InMemoryDemoSessions } from '../../../testing/in-memory-demo-sessions';
import { issueSessionToken } from './session-token';

const session = {
  id: '0190f0a0-0000-7000-8000-000000000001',
  organizationId: '0190f0a0-0000-7000-8000-00000000000a',
  siteId: '0190f0a0-0000-7000-8000-0000000000d1',
  weekStartsOn: Temporal.PlainDate.from('2026-12-28'),
  createdAt: Temporal.Instant.from('2026-12-24T10:00:00Z'),
  expiresAt: Temporal.Instant.from('2026-12-25T10:00:00Z'),
};

function requestWith(headers: Record<string, string>): Request {
  return { headers } as unknown as Request;
}

describe('visiteur de la démonstration', () => {
  const token = issueSessionToken();
  const cookie = `autre=1; __Host-trame-demo=${token.value}`;
  let clock: FixedClock;
  let visitors: ActorResolver;

  beforeEach(async () => {
    clock = new FixedClock('2026-12-24T12:00:00Z');
    const sessions = new InMemoryDemoSessions();
    await sessions.add(session, 'cle');
    await sessions.addToken(session.id, token.hash);
    visitors = demoVisitorResolver(sessions, clock);
  });

  it('tire l’organisation de la session enregistrée, avec les droits d’un manager visiteur', async () => {
    expect(await visitors(requestWith({ cookie }))).toEqual({
      userId: session.id,
      organizationId: session.organizationId,
      roles: ['manager', 'demo-visitor'],
      expiresAtEpochMilliseconds: session.expiresAt.epochMilliseconds,
    });
  });

  it('ne reconnaît ni cookie absent, ni jeton inconnu, ni valeur mal formée', async () => {
    const unknown = `__Host-trame-demo=${issueSessionToken().value}`;

    expect(await visitors(requestWith({}))).toBeUndefined();
    expect(await visitors(requestWith({ cookie: unknown }))).toBeUndefined();
    expect(await visitors(requestWith({ cookie: '__Host-trame-demo=x' }))).toBeUndefined();
  });

  it('coupe l’accès à l’échéance exacte', async () => {
    clock.set(session.expiresAt.subtract({ milliseconds: 1 }));
    expect(await visitors(requestWith({ cookie }))).toBeDefined();

    clock.set(session.expiresAt);
    expect(await visitors(requestWith({ cookie }))).toBeUndefined();
  });

  it('BDD : un jeton de connexion refusé ne se rabat jamais sur la démonstration', async () => {
    const refusedAccount: ActorResolver = () => undefined;
    const resolve = accountOrVisitorResolver(refusedAccount, visitors);

    const both = requestWith({ authorization: 'Bearer expiré', cookie });
    expect(await resolve(both)).toBeUndefined();
    expect(await resolve(requestWith({ cookie }))).toBeDefined();
  });

  it('un jeton de connexion valide l’emporte sur le cookie', async () => {
    const admin: Actor = { userId: 'u-1', organizationId: 'org-a', roles: ['admin'] };
    const resolve = accountOrVisitorResolver(() => admin, visitors);

    expect(await resolve(requestWith({ authorization: 'Bearer valide', cookie }))).toBe(admin);
  });
});
