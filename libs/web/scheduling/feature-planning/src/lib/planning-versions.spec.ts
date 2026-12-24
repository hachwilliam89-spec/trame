import { planningView } from './planning-view';
import { feasible, wholeDays, withAbsence } from './comparison/demo-week-changes.fixture';
import {
  DEMO_CATALOG,
  DEMO_NEEDS,
  demoGeneration,
  needsWith,
  personId,
  planWithout,
} from './comparison/demo-week.fixture';
import { gridChanges, versionLabel } from './planning-versions';

describe('Repères Avant / Après (US-095)', () => {
  const full = demoGeneration('avant');
  const absent = demoGeneration(
    'après',
    DEMO_NEEDS,
    planWithout({
      person: 'yanis',
      day: 0,
      slot: 'morning',
      position: 'forkliftDriver',
    }),
  );

  it('repère une affectation retirée ou ajoutée au même endroit dans les deux sens', () => {
    const key = personId('yanis') + '/2026-12-07';
    const removed = gridChanges(full, absent, DEMO_CATALOG);
    expect(removed.cells.get(key)).toEqual(['Cariste · Matin · Retirée']);
    expect(removed.employees.get(personId('yanis'))).toBe(1);
    expect(removed.days.get('2026-12-07')).toBe(1);
    expect(gridChanges(absent, full, DEMO_CATALOG).cells.get(key)).toEqual([
      'Cariste · Matin · Ajoutée',
    ]);
  });

  it('repère le besoin réduit du samedi sans annoncer un changement de salarié', () => {
    const reduced = needsWith({ day: 5, slot: 'morning', position: 'forkliftDriver', required: 2 });
    const changes = gridChanges(full, demoGeneration('après', reduced), DEMO_CATALOG);
    expect(changes.days.get('2026-12-12')).toBe(1);
    expect(changes.positions.size).toBe(1);
    expect(changes.cells.size).toBe(0);
  });

  it('repère une absence un jour sans besoin et évite le double compte avec un retrait', () => {
    const monday = withAbsence(absent, 'yanis', wholeDays(0), 420);
    const after = withAbsence(monday, 'yanis', wholeDays(6), 0);
    const changes = gridChanges(full, after, DEMO_CATALOG);
    expect(changes.days.get('2026-12-07')).toBe(1);
    expect(changes.days.get('2026-12-13')).toBe(1);
    expect(changes.employees.get(personId('yanis'))).toBe(2);
  });

  it('garde la ligne du salarié retiré du site', () => {
    const view = planningView(full, { ...DEMO_CATALOG, employees: [] });
    expect(view.team[0]?.name).toBe('Salarié retiré du site');
  });

  it('réserve le meilleur résultat possible à une preuve d’optimalité', () => {
    expect(versionLabel(full)).toContain('meilleur résultat possible');
    expect(versionLabel(feasible(full))).toContain('un meilleur peut exister');
  });
});
