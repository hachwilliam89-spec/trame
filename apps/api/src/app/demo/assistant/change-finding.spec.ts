import type { AdjustmentViolationV1 } from '@trame/shared/contracts';
import type { AssistantCatalog } from './assistant-catalog';
import { describeFinding } from './change-finding';

const EMPLOYEE_ID = '0190f0a0-0000-7000-8000-000000000001';
const FORKLIFT_ID = '0190f0a0-0000-7000-8000-000000000002';
const catalog: AssistantCatalog = {
  positionNames: new Map(),
  shiftTemplateLabels: new Map(),
  skillNames: new Map([[FORKLIFT_ID, 'CACES 3']]),
  employeeReferences: new Map([[EMPLOYEE_ID, 'S07']]),
};

function violation(facts: Partial<AdjustmentViolationV1>): AdjustmentViolationV1 {
  return {
    ruleId: 'UN_SEUL_SHIFT',
    employeeId: EMPLOYEE_ID,
    shiftIds: [],
    blocking: true,
    measure: null,
    missingSkills: [],
    ...facts,
  };
}

function measured(measuredMinutes: number, limitMinutes: number) {
  return { measure: { measuredMinutes, limitMinutes } };
}

describe('describeFinding', () => {
  it.each<[string, Partial<AdjustmentViolationV1>]>([
    ['Deux créneaux se chevauchent.', { ruleId: 'UN_SEUL_SHIFT' }],
    ['Absence déclarée pendant ce créneau.', { ruleId: 'INDISPONIBILITE' }],
    [
      '45 min de repos entre deux créneaux, 11 h au minimum.',
      { ruleId: 'REPOS_QUOTIDIEN_MIN', ...measured(45, 660) },
    ],
    [
      '10 h 05 de travail dans la journée, 10 h au maximum.',
      { ruleId: 'DUREE_QUOTIDIENNE_MAX', ...measured(605, 600) },
    ],
    [
      '49 h de travail dans la semaine, 48 h au maximum.',
      { ruleId: 'DUREE_HEBDOMADAIRE_MAX', ...measured(2940, 2880) },
    ],
    [
      '42 h dans la semaine, 35 h au maximum dans son contrat.',
      { ruleId: 'VOLUME_CONTRACTUEL', ...measured(2520, 2100) },
    ],
    [
      '21 h dans la semaine, 28 h au minimum dans son contrat.',
      { ruleId: 'VOLUME_CONTRACTUEL', blocking: false, ...measured(1260, 1680) },
    ],
    [
      'Compétence « CACES 3 » manquante.',
      {
        ruleId: 'HABILITATION_REQUISE',
        missingSkills: [{ skillId: FORKLIFT_ID, expiredOn: null }],
      },
    ],
  ])('%s', (explanation, facts) => {
    const finding = describeFinding(violation(facts), catalog);

    expect(finding).toMatchObject({
      employee: 'S07',
      explanation,
      isBlocking: facts.blocking ?? true,
      measuredMinutes: facts.measure?.measuredMinutes ?? null,
      limitMinutes: facts.measure?.limitMinutes ?? null,
    });
  });
});
