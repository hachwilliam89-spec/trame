import type { ScheduleGenerationV1 } from '@trame/shared/contracts/scheduling';
import {
  compareGenerations,
  type GenerationComparison,
  type PlanningComparison,
} from './compare-generations';
import { DEMO_CATALOG, DEMO_NEEDS, demoGeneration, planWithout } from './demo-week.fixture';
import {
  calculatedAt,
  cancelled,
  recalculatedFrom,
  wholeDays,
  withAbsence,
  withRule,
  withoutSchedule,
} from './demo-week-changes.fixture';

const BEFORE = demoGeneration('avant');

function compareWithBefore(after: ScheduleGenerationV1): GenerationComparison {
  return compareGenerations(BEFORE, recalculatedFrom(after, BEFORE), DEMO_CATALOG);
}

function planningComparison(comparison: GenerationComparison): PlanningComparison {
  if (comparison.kind === 'compared') return comparison;
  throw new Error(`comparaison de deux plannings attendue, reçu « ${comparison.kind} »`);
}

/** Une durée hebdomadaire de 20 h que personne ne peut tenir avec ces besoins. */
function infeasibleAt(time: string): ScheduleGenerationV1 {
  const after = withRule(demoGeneration('20 h'), {
    id: 'DUREE_HEBDOMADAIRE_MAX',
    maximumMinutes: 1200,
  });
  return calculatedAt(withoutSchedule(after, 'INFEASIBLE'), time);
}

describe('comparaison de deux générations (US-095)', () => {
  it('BDD : une absence retire une affectation : plannings, données, heures et preuve réunis', () => {
    const after = withAbsence(
      demoGeneration(
        'absence',
        DEMO_NEEDS,
        planWithout({ person: 'yanis', day: 0, slot: 'morning', position: 'forkliftDriver' }),
      ),
      'yanis',
      wholeDays(0),
      420,
    );

    const comparison = planningComparison(compareWithBefore(calculatedAt(after, '14:09')));

    expect(comparison.summary.before.assignedPlaces).toBe(50);
    expect(comparison.summary.after.assignedPlaces).toBe(49);
    expect(comparison.assignments.removedCount).toBe(1);
    expect(comparison.unchangedAssignments).toBeUndefined();
    expect(comparison.coverage.map((position) => position.label)).toEqual([
      'Cariste · lundi matin : 2 sur 2 → 1 sur 2',
    ]);
    expect(comparison.shortfalls.map((slot) => [slot.slotLabel, slot.summary])).toEqual([
      ['Lundi matin', 'nouveau manque'],
      ['Samedi matin', 'manque déjà présent'],
    ]);
    expect(comparison.inputs.summary).toBe('1 donnée diffère');
    expect(comparison.hours.map((change) => [change.name, change.hoursLabel])).toEqual([
      ['Yanis Morel', '28 h → 21 h'],
    ]);
    expect(comparison.proof.after.modeLabel).toBe('Au plus près du planning de 14 h 02');
  });

  it('BDD : aucun planning après : le verdict d’abord, le planning d’avant reste affiché', () => {
    const comparison = compareWithBefore(infeasibleAt('14:25'));

    expect(comparison).toEqual({
      kind: 'withoutPlanning',
      verdicts: [
        'Calcul de 14 h 25 : aucun planning ne respecte les règles vérifiées avec ces données. Terminé en 1,8 s.',
      ],
      keptPlanning: 'Le planning d’avant, calculé à 14 h 02, reste affiché.',
      inputs: {
        items: [
          expect.objectContaining({
            subject: 'Durée hebdomadaire maximale',
            change: '48 h → 20 h',
          }),
        ],
        summary: '1 donnée diffère',
      },
      proof: {
        before: expect.objectContaining({ status: 'OPTIMAL' }),
        after: expect.objectContaining({ status: 'INFEASIBLE' }),
      },
    });
  });

  it('BDD : même forme sans planning pour UNKNOWN et CANCELLED', () => {
    const unknown = calculatedAt(withoutSchedule(demoGeneration('délai'), 'UNKNOWN'), '14:25');
    const stopped = calculatedAt(cancelled(demoGeneration('annulé')), '14:25');

    const verdicts = [compareWithBefore(unknown), compareWithBefore(stopped)].map((comparison) =>
      comparison.kind === 'withoutPlanning' ? comparison.verdicts : comparison.kind,
    );

    expect(verdicts).toEqual([
      [
        'Calcul de 14 h 25 : délai atteint sans solution. En 30 s, le moteur n’a ni trouvé de planning, ni prouvé qu’il n’en existe pas.',
      ],
      ['Calcul annulé à 14 h 25.'],
    ]);
  });

  it('sans planning avant, ne compare rien et ne dit pas qu’un planning reste affiché', () => {
    const before = withoutSchedule(BEFORE, 'INFEASIBLE');
    const after = calculatedAt(demoGeneration('après'), '14:09');

    const onlyBefore = compareGenerations(before, after, DEMO_CATALOG);
    const neither = compareGenerations(before, infeasibleAt('14:25'), DEMO_CATALOG);

    expect(onlyBefore).toMatchObject({
      kind: 'withoutPlanning',
      verdicts: [
        'Calcul de 14 h 02 : aucun planning ne respecte les règles vérifiées avec ces données. Terminé en 1,8 s.',
      ],
      keptPlanning: undefined,
    });
    expect(neither).toMatchObject({
      kind: 'withoutPlanning',
      verdicts: [
        'Calcul de 14 h 25 : aucun planning ne respecte les règles vérifiées avec ces données. Terminé en 1,8 s.',
        'Calcul de 14 h 02 : aucun planning ne respecte les règles vérifiées avec ces données. Terminé en 1,8 s.',
      ],
      keptPlanning: undefined,
    });
  });

  it('BDD : deux semaines ou deux sites différents : refusée, la semaine d’après est proposée', () => {
    const nextWeek = { ...demoGeneration('semaine 51'), weekStartsOn: '2026-12-14' };
    const otherSite = {
      ...demoGeneration('autre site'),
      siteId: '0190f0a0-0000-7000-8000-000000000002',
    };

    expect(compareGenerations(BEFORE, nextWeek, DEMO_CATALOG)).toEqual({
      kind: 'refused',
      reason: 'Ces deux calculs ne portent pas sur la même semaine',
      detail:
        'L’un porte sur la semaine 50, l’autre sur la semaine 51. Seuls deux calculs de la même semaine et du même site se comparent.',
      openLabel: 'Ouvrir le planning de la semaine 51',
      siteId: BEFORE.siteId,
      weekStartsOn: '2026-12-14',
    });
    expect(compareGenerations(BEFORE, otherSite, DEMO_CATALOG)).toEqual({
      kind: 'refused',
      reason: 'Ces deux calculs ne portent pas sur le même site',
      detail: 'Seuls deux calculs de la même semaine et du même site se comparent.',
      openLabel: 'Ouvrir le planning de la semaine 50',
      siteId: '0190f0a0-0000-7000-8000-000000000002',
      weekStartsOn: BEFORE.weekStartsOn,
    });
  });
});
