import { z } from 'zod';
import {
  assistantAuthorizationDecisionV1,
  assistantAuthorizationV1,
} from './assistant-authorization.v1';
import { assistantContextV1 } from './assistant-context.v1';
import {
  assistantConstraintsV1,
  assistantCoverageV1,
  assistantPlanningV1,
  readAssistantConstraintsRequestV1,
  readAssistantCoverageRequestV1,
  readAssistantPlanningRequestV1,
} from './assistant-planning.v1';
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
    ['planning demandé par un assistant', readAssistantPlanningRequestV1],
    ['planning lu par un assistant', assistantPlanningV1],
    ['couverture demandée par un assistant', readAssistantCoverageRequestV1],
    ['couverture lue par un assistant', assistantCoverageV1],
    ['contraintes demandées par un assistant', readAssistantConstraintsRequestV1],
    ['contraintes lues par un assistant', assistantConstraintsV1],
  ])('exporte le schéma échangé en JSON Schema : %s (ADR-0018)', (_name, schema) => {
    expect(() => z.toJSONSchema(schema, { io: 'input', target: 'draft-2020-12' })).not.toThrow();
  });

  it('accepte une session complète et refuse une échéance sans fuseau', () => {
    expect(demoSessionV1.safeParse(session).success).toBe(true);
    expect(demoSessionV1.safeParse({ ...session, expiresAt: '2026-12-25T10:00' }).success).toBe(
      false,
    );
  });

  it('refuse un jour mal écrit et un filtre inconnu dans une lecture d’assistant', () => {
    const accepts = (request: object) => readAssistantPlanningRequestV1.safeParse(request).success;

    expect(accepts({ day: '2026-12-29', position: 'Cariste', employee: 'S01' })).toBe(true);
    expect(accepts({ day: 'mardi' })).toBe(false);
    expect(accepts({ siteId: session.siteId })).toBe(false);
  });

  it("ne laisse passer ni l'organisation ni un jeton", () => {
    const parsed = demoSessionV1.parse({ ...session, organizationId: 'x', token: 'y' });

    expect(parsed).toEqual(session);
  });
});
