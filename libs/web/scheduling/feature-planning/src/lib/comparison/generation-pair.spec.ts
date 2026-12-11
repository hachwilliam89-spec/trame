import type { PlanningCatalog } from '@trame/web/scheduling/data-access';
import {
  DEMO_CATALOG,
  DEMO_PLAN,
  demoGeneration,
  needsWith,
  personId,
  planWithout,
} from './demo-week.fixture';
import { generationPair } from './generation-pair';

const TUESDAY_AFTERNOON_DRIVER = { day: 1, slot: 'afternoon', position: 'forkliftDriver' } as const;

describe('mise en regard de deux générations (US-095)', () => {
  it('relie les cases par leur jour, leur créneau et leur poste, jamais par l’identifiant de leur shift', () => {
    const pair = generationPair(demoGeneration('avant'), demoGeneration('après'), DEMO_CATALOG);

    expect(pair.shifts).toHaveLength(26);
    const first = pair.shifts[0];
    expect(first?.before?.shift.id).toBe('avant/0');
    expect(first?.after?.shift.id).toBe('après/0');
    expect(first?.before?.employeeIds).toEqual(first?.after?.employeeIds);
    expect(pair.shifts.every((compared) => compared.before !== undefined)).toBe(true);
    expect(pair.shifts.every((compared) => compared.after !== undefined)).toBe(true);
  });

  it('garde une case présente d’un seul côté, dans l’ordre des jours, des créneaux et des postes', () => {
    const sundayReceiver = { day: 6, slot: 'morning', position: 'receiver', required: 1 } as const;
    const before = demoGeneration('avant');
    const after = demoGeneration(
      'après',
      needsWith({ ...TUESDAY_AFTERNOON_DRIVER, required: 0 }).concat(sundayReceiver),
      planWithout({ person: 'ines', ...TUESDAY_AFTERNOON_DRIVER }),
    );

    const pair = generationPair(before, after, DEMO_CATALOG);

    const tuesday = pair.shifts.filter((compared) => compared.named.shift.date === '2026-12-08');
    expect(
      tuesday.map((compared) => [compared.named.kind.label, compared.named.positionName]),
    ).toEqual([
      ['Matin', 'Cariste'],
      ['Matin', 'Préparateur de commandes'],
      ['Matin', 'Réceptionnaire'],
      ['Après-midi', 'Cariste'],
      ['Après-midi', 'Préparateur de commandes'],
    ]);
    const removedNeed = tuesday[3];
    expect(removedNeed?.before?.employeeIds).toEqual([personId('ines')]);
    expect(removedNeed?.after).toBeUndefined();
    const last = pair.shifts.at(-1);
    expect(last?.named.day.name).toBe('Dimanche');
    expect(last?.before).toBeUndefined();
    expect(last?.after?.shift.requiredCount).toBe(1);
  });

  it('nomme « Salarié retiré du site » un salarié que le site ne connaît plus', () => {
    const catalog = {
      ...DEMO_CATALOG,
      employees: DEMO_CATALOG.employees.filter((employee) => employee.id !== personId('julien')),
    } as PlanningCatalog;

    const pair = generationPair(
      demoGeneration('avant'),
      demoGeneration('après', undefined, DEMO_PLAN),
      catalog,
    );

    expect(pair.nameOf(personId('julien'))).toBe('Salarié retiré du site');
    expect(pair.nameOf(personId('camille'))).toBe('Camille Laurent');
  });
});
