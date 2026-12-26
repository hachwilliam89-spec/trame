import { z } from 'zod';
import {
  adjustScheduleRequestV1,
  reviseScheduleDraftRequestV1,
  scheduleDraftV1,
} from './schedule-draft.v1';

const assignment = {
  shiftId: 'lundi-matin',
  employeeId: '0190f0a0-0000-7000-8000-000000000041',
};
const draft = {
  generationId: '0190f0a0-0000-7000-8000-0000000000e1',
  version: 0,
  schedule: { assignments: [assignment], shortfalls: [] },
  adjustments: [],
  violations: [],
  canUndo: false,
  canRedo: false,
  updatedAt: null,
};

describe('contrats du brouillon d’un planning (US-073)', () => {
  it('exporte chaque schéma échangé en JSON Schema (ADR-0018)', () => {
    for (const schema of [scheduleDraftV1, adjustScheduleRequestV1, reviseScheduleDraftRequestV1]) {
      expect(() => z.toJSONSchema(schema, { io: 'input', target: 'draft-2020-12' })).not.toThrow();
    }
  });

  it('accepte un brouillon intact ou ajusté, à une version positive', () => {
    const adjustments = [{ removed: [assignment], added: [] }];
    const adjusted = {
      ...draft,
      adjustments,
      version: 3,
      canUndo: true,
      updatedAt: '2026-11-17T10:00:00Z',
    };

    expect(scheduleDraftV1.safeParse(draft).success).toBe(true);
    expect(scheduleDraftV1.safeParse(adjusted).success).toBe(true);
    expect(scheduleDraftV1.safeParse({ ...draft, version: -1 }).success).toBe(false);
    expect(scheduleDraftV1.safeParse({ ...draft, adjustments: undefined }).success).toBe(false);
  });

  it('exige la version attendue, sans champ inattendu', () => {
    const adjustment = { removed: [assignment], added: [] };

    expect(adjustScheduleRequestV1.safeParse({ expectedVersion: 0, adjustment }).success).toBe(
      true,
    );
    expect(adjustScheduleRequestV1.safeParse({ adjustment }).success).toBe(false);
    expect(reviseScheduleDraftRequestV1.safeParse({ expectedVersion: 1 }).success).toBe(true);
    expect(
      reviseScheduleDraftRequestV1.safeParse({ expectedVersion: 1, force: true }).success,
    ).toBe(false);
  });
});
