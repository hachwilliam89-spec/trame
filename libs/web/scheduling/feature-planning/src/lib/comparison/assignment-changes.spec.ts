import { assignmentChanges, type AssignmentChanges } from './assignment-changes';
import {
  DEMO_CATALOG,
  DEMO_NEEDS,
  DEMO_PLAN,
  demoGeneration,
  needsWith,
  personId,
  planWithout,
  type Assignment,
  type Need,
} from './demo-week.fixture';
import { generationPair } from './generation-pair';

const H30_REMOVED: Assignment[] = [
  { person: 'hugo', day: 0, slot: 'afternoon', position: 'orderPicker' },
  { person: 'mehdi', day: 3, slot: 'afternoon', position: 'orderPicker' },
  { person: 'lucas', day: 4, slot: 'morning', position: 'receiver' },
  { person: 'sarah', day: 5, slot: 'morning', position: 'orderPicker' },
];

function changesAfter(plan: readonly Assignment[], needs: readonly Need[] = DEMO_NEEDS) {
  const pair = generationPair(
    demoGeneration('avant'),
    demoGeneration('après', needs, plan),
    DEMO_CATALOG,
  );
  return assignmentChanges(pair);
}

function totals(changes: AssignmentChanges) {
  return {
    removed: changes.removedCount,
    added: changes.addedCount,
    moved: changes.movedCount,
    unchanged: changes.unchangedCount,
  };
}

describe('affectations : avant → après (US-095)', () => {
  it('BDD : une absence retire l’affectation de Yanis Morel, montrée avec la couverture de son poste', () => {
    const changes = changesAfter(
      planWithout({ person: 'yanis', day: 0, slot: 'morning', position: 'forkliftDriver' }),
    );

    expect(changes.employees).toEqual([
      {
        employeeId: personId('yanis'),
        name: 'Yanis Morel',
        removed: [
          expect.objectContaining({
            date: '2026-12-07',
            dayLabel: 'Lundi 7',
            shiftLabel: 'Matin',
            hours: '06 h–13 h 20',
            positionName: 'Cariste',
            coverage: expect.objectContaining({
              label: 'Cariste · lundi matin : 2 sur 2 → 1 sur 2',
              before: { assigned: 2, required: 2 },
              after: { assigned: 1, required: 2 },
            }),
          }),
        ],
        added: [],
        moved: [],
        unchangedCount: 3,
      },
    ]);
    expect(totals(changes)).toEqual({ removed: 1, added: 0, moved: 0, unchanged: 49 });
  });

  it('BDD : un besoin réduit ne change aucune affectation', () => {
    const changes = changesAfter(
      DEMO_PLAN,
      needsWith({ day: 5, slot: 'morning', position: 'forkliftDriver', required: 2 }),
    );

    expect(changes.employees).toEqual([]);
    expect(totals(changes)).toEqual({ removed: 0, added: 0, moved: 0, unchanged: 50 });
  });

  it('BDD : une règle plus stricte retire quatre affectations, dans l’ordre de la semaine', () => {
    const changes = changesAfter(planWithout(...H30_REMOVED));

    expect(
      changes.employees.map((employee) => [
        employee.name,
        employee.removed.map((assignment) => assignment.coverage.label),
      ]),
    ).toEqual([
      ['Hugo Lemoine', ['Préparateur de commandes · lundi après-midi : 3 sur 3 → 2 sur 3']],
      ['Mehdi Caron', ['Préparateur de commandes · jeudi après-midi : 3 sur 3 → 2 sur 3']],
      ['Lucas Girard', ['Réceptionnaire · vendredi matin : 1 sur 1 → 0 sur 1']],
      ['Sarah Benali', ['Préparateur de commandes · samedi matin : 2 sur 2 → 1 sur 2']],
    ]);
    expect(totals(changes)).toEqual({ removed: 4, added: 0, moved: 0, unchanged: 46 });
  });

  it('BDD : mêmes données, même planning : aucune affectation ne change', () => {
    const changes = changesAfter(DEMO_PLAN);

    expect(changes.employees).toEqual([]);
    expect(totals(changes)).toEqual({ removed: 0, added: 0, moved: 0, unchanged: 50 });
  });

  it('apparie dans l’ordre des jours une affectation perdue et une gagnée par le même salarié', () => {
    const lost: Assignment[] = [
      { person: 'julien', day: 1, slot: 'morning', position: 'orderPicker' },
      { person: 'julien', day: 2, slot: 'morning', position: 'orderPicker' },
    ];
    const gained: Assignment = {
      person: 'julien',
      day: 3,
      slot: 'afternoon',
      position: 'orderPicker',
    };

    const changes = changesAfter([...planWithout(...lost), gained]);

    const julien = changes.employees[0];
    expect(julien?.name).toBe('Julien Faure');
    expect(julien?.moved).toEqual([
      {
        from: expect.objectContaining({ dayLabel: 'Mardi 8', shiftLabel: 'Matin' }),
        to: expect.objectContaining({ dayLabel: 'Jeudi 10', shiftLabel: 'Après-midi' }),
      },
    ]);
    expect(julien?.removed).toEqual([
      expect.objectContaining({ dayLabel: 'Mercredi 9', shiftLabel: 'Matin' }),
    ]);
    expect(julien?.added).toEqual([]);
    expect(julien?.unchangedCount).toBe(2);
    expect(totals(changes)).toEqual({ removed: 1, added: 0, moved: 1, unchanged: 48 });
  });

  it('montre une affectation ajoutée avec la couverture de son poste', () => {
    const changes = changesAfter(
      [...DEMO_PLAN, { person: 'lea', day: 5, slot: 'morning', position: 'orderPicker' }],
      needsWith({ day: 5, slot: 'morning', position: 'orderPicker', required: 3 }),
    );

    expect(changes.employees).toEqual([
      expect.objectContaining({
        name: 'Léa Rousseau',
        removed: [],
        added: [
          expect.objectContaining({
            dayLabel: 'Samedi 12',
            coverage: expect.objectContaining({
              label: 'Préparateur de commandes · samedi matin : 2 sur 2 → 3 sur 3',
            }),
          }),
        ],
        unchangedCount: 4,
      }),
    ]);
    expect(totals(changes)).toEqual({ removed: 0, added: 1, moved: 0, unchanged: 50 });
  });

  it('retire les affectations d’un besoin supprimé', () => {
    const tuesdayDrivers = { day: 1, slot: 'afternoon', position: 'forkliftDriver' } as const;

    const changes = changesAfter(
      planWithout({ person: 'ines', ...tuesdayDrivers }),
      needsWith({ ...tuesdayDrivers, required: 0 }),
    );

    expect(changes.employees).toEqual([
      expect.objectContaining({
        name: 'Inès Fabre',
        removed: [
          expect.objectContaining({
            dayLabel: 'Mardi 8',
            coverage: expect.objectContaining({
              label: 'Cariste · mardi après-midi : 1 sur 1 → 0 sur 0',
            }),
          }),
        ],
      }),
    ]);
  });
});
