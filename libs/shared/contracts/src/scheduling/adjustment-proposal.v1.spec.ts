import { z } from 'zod';
import { adjustmentProposalsV1, applyProposalRequestV1 } from './adjustment-proposal.v1';

const proposal = {
  id: '0190f0a0-0000-7000-8000-0000000000f1',
  generationId: '0190f0a0-0000-7000-8000-0000000000e1',
  adjustment: {
    removed: [{ shiftId: 'lundi-matin', employeeId: '0190f0a0-0000-7000-8000-000000000041' }],
    added: [],
  },
  status: 'PENDING',
  check: { verdict: 'FEASIBLE', accepted: true, violations: [], coverage: [] },
  createdAt: '2026-11-17T10:00:00Z',
};

describe('contrats des propositions d’un assistant (#168)', () => {
  it('exporte chaque schéma échangé en JSON Schema (ADR-0018)', () => {
    for (const schema of [adjustmentProposalsV1, applyProposalRequestV1]) {
      expect(() => z.toJSONSchema(schema, { io: 'input', target: 'draft-2020-12' })).not.toThrow();
    }
  });

  it('accepte une proposition en attente ou dépassée, jamais un autre état', () => {
    const accepts = (changes: object) =>
      adjustmentProposalsV1.safeParse({ proposals: [{ ...proposal, ...changes }] }).success;

    expect(accepts({})).toBe(true);
    expect(accepts({ status: 'OUTDATED', check: null })).toBe(true);
    expect(accepts({ status: 'APPLIED' })).toBe(false);
  });

  it('exige la version attendue, sans champ inattendu', () => {
    expect(applyProposalRequestV1.safeParse({ expectedVersion: 0 }).success).toBe(true);
    expect(applyProposalRequestV1.safeParse({}).success).toBe(false);
    expect(applyProposalRequestV1.safeParse({ expectedVersion: 0, force: true }).success).toBe(
      false,
    );
  });
});
