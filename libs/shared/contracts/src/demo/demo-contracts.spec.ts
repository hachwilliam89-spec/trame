import { z } from 'zod';
import {
  assistantAuthorizationDecisionV1,
  assistantAuthorizationV1,
} from './assistant-authorization.v1';
import { assistantContextV1 } from './assistant-context.v1';
import { demoSessionV1 } from './demo-session.v1';

const session = {
  siteId: '0190f0a0-0000-7000-8000-0000000000d1',
  weekStartsOn: '2026-12-28',
  expiresAt: '2026-12-25T10:00:00Z',
};

describe('contrats de la démonstration', () => {
  it.each([
    ['session', demoSessionV1],
    ['demande d’un assistant', assistantAuthorizationV1],
    ['décision sur cette demande', assistantAuthorizationDecisionV1],
    ['contexte lu par un assistant', assistantContextV1],
  ])('exporte le schéma échangé en JSON Schema : %s (ADR-0018)', (_name, schema) => {
    expect(() => z.toJSONSchema(schema, { io: 'input', target: 'draft-2020-12' })).not.toThrow();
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
