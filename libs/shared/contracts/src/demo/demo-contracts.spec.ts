import { z } from 'zod';
import { demoSessionV1 } from './demo-session.v1';

const session = {
  siteId: '0190f0a0-0000-7000-8000-0000000000d1',
  weekStartsOn: '2026-12-28',
  expiresAt: '2026-12-25T10:00:00Z',
};

describe('contrats de la démonstration', () => {
  it('exporte le schéma échangé en JSON Schema (ADR-0018)', () => {
    expect(() =>
      z.toJSONSchema(demoSessionV1, { io: 'input', target: 'draft-2020-12' }),
    ).not.toThrow();
  });

  it('accepte une session complète et refuse une échéance sans fuseau', () => {
    expect(demoSessionV1.safeParse(session).success).toBe(true);
    expect(demoSessionV1.safeParse({ ...session, expiresAt: '2026-12-25T10:00' }).success).toBe(
      false,
    );
  });

  it("ne laisse passer ni l'organisation ni un jeton", () => {
    const parsed = demoSessionV1.parse({ ...session, organizationId: 'x', token: 'y' });

    expect(parsed).toEqual(session);
  });
});
