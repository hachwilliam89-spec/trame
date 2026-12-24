import { FixedClock } from '@trame/platform/clock';
import { UuidV7Generator } from '@trame/platform/ids';
import { assembleDemoPreparationSteps } from '../demo-planning-steps';
import { inMemoryDemoRepositories } from '../../../testing/in-memory-demo-repositories';
import type { DemoUnitOfWork } from '../load-demo-warehouse';
import { type DemoEntrySteps, EnterDemo, EntryRetryExpiredError } from './enter-demo';
import { InMemoryDemoSessions } from '../../../testing/in-memory-demo-sessions';

const FIRST_KEY = '7b0c1c1e-4c7e-4a53-9d0e-0a1b2c3d4e5f';
const SECOND_KEY = '0f6f2f0a-9a36-4b7c-8f0d-5e4d3c2b1a00';

describe('EnterDemo (US-021)', () => {
  let clock: FixedClock;
  let sessions: InMemoryDemoSessions;
  let enterDemo: EnterDemo;

  beforeEach(() => {
    clock = new FixedClock('2026-12-24T10:00:00Z');
    sessions = new InMemoryDemoSessions();
    const ids = new UuidV7Generator(clock);
    const steps = {
      ...assembleDemoPreparationSteps(inMemoryDemoRepositories(), clock, ids),
      sessions,
    };
    const unitOfWork: DemoUnitOfWork<DemoEntrySteps> = {
      run: (_organizationId, work) => work(steps),
    };
    enterDemo = new EnterDemo(sessions, unitOfWork, clock, ids);
  });

  it('ouvre une session de 24 heures sur la semaine préparée', async () => {
    const { session, newToken } = await enterDemo.execute({ entryKey: FIRST_KEY });

    expect(newToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(session.weekStartsOn.toString()).toBe('2026-12-28');
    expect(session.expiresAt.toString()).toBe('2026-12-25T10:00:00Z');
  });

  it('donne à chaque visiteur sa propre organisation', async () => {
    const first = await enterDemo.execute({ entryKey: FIRST_KEY });
    const second = await enterDemo.execute({ entryKey: SECOND_KEY });

    expect(second.session.organizationId).not.toBe(first.session.organizationId);
    expect(second.newToken).not.toBe(first.newToken);
  });

  it('rend sa session au navigateur qui revient, sans la prolonger ni changer son jeton', async () => {
    const first = await enterDemo.execute({ entryKey: FIRST_KEY });
    clock.advance({ hours: 2 });

    const back = await enterDemo.execute({ entryKey: SECOND_KEY, currentToken: first.newToken });

    expect(back).toEqual({ session: first.session });
    expect(sessions.all()).toHaveLength(1);
  });

  it('reprend une entrée interrompue avec un nouveau jeton, sans seconde organisation', async () => {
    const lost = await enterDemo.execute({ entryKey: FIRST_KEY });
    clock.advance({ minutes: 9 });

    const resumed = await enterDemo.execute({ entryKey: FIRST_KEY });

    expect(resumed.session).toEqual(lost.session);
    expect(resumed.newToken).toBeDefined();
    expect(resumed.newToken).not.toBe(lost.newToken);
    expect(sessions.all()).toHaveLength(1);
  });

  it('ne reprend plus une entrée après dix minutes : la clé n’est pas un second mot de passe', async () => {
    await enterDemo.execute({ entryKey: FIRST_KEY });
    clock.advance({ minutes: 10 });

    await expect(enterDemo.execute({ entryKey: FIRST_KEY })).rejects.toThrow(
      EntryRetryExpiredError,
    );
  });

  it('ouvre une nouvelle démonstration quand la session du navigateur a expiré', async () => {
    const first = await enterDemo.execute({ entryKey: FIRST_KEY });
    clock.advance({ hours: 24 });

    const next = await enterDemo.execute({ entryKey: SECOND_KEY, currentToken: first.newToken });

    expect(next.session.organizationId).not.toBe(first.session.organizationId);
    expect(next.newToken).toBeDefined();
  });
});
