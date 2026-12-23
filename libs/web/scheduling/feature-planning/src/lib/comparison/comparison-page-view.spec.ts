import { comparisonHeading, comparisonPageModel } from './comparison-page-view';
import {
  DEMO_CATALOG,
  DEMO_NEEDS,
  demoGeneration,
  needsWith,
  planWithout,
} from './demo-week.fixture';
import {
  calculatedAt,
  recalculatedFrom,
  wholeDays,
  withAbsence,
  withLongShiftWarning,
  withRule,
  withoutSchedule,
} from './demo-week-changes.fixture';

const BEFORE = demoGeneration('avant');

describe('en-tête de la comparaison (US-095)', () => {
  it('titre la semaine et le site, puis dit ce que désignent « avant » et « après »', () => {
    const after = recalculatedFrom(calculatedAt(demoGeneration('après'), '14:09'), BEFORE);

    expect(comparisonHeading(BEFORE, after, DEMO_CATALOG)).toEqual({
      backLabel: 'Planning de la semaine 50',
      backQuery: { site: BEFORE.siteId, semaine: '2026-12-07' },
      eyebrow: 'Semaine 50 · 7–13 décembre 2026 · Entrepôt de démonstration',
      beforeLabel: 'planning calculé à 14 h 02',
      afterLabel: 'nouveau calcul à 14 h 09, lancé au plus près du planning d’avant',
    });
  });

  it('dit « calcul » pour la génération d’avant quand elle n’a pas produit de planning', () => {
    const before = withoutSchedule(BEFORE, 'INFEASIBLE');
    const after = calculatedAt(demoGeneration('après'), '14:09');

    expect(comparisonHeading(before, after, DEMO_CATALOG).beforeLabel).toBe('calcul de 14 h 02');
  });

  it('ne prête pas à un calcul complet de rester au plus près du planning d’avant', () => {
    const after = calculatedAt(demoGeneration('complet'), '14:09');

    expect(comparisonHeading(BEFORE, after, DEMO_CATALOG).afterLabel).toBe(
      'nouveau calcul à 14 h 09',
    );
  });
});

describe('page de comparaison, prête à afficher (US-095)', () => {
  it('BDD : une absence, le poste touché, le salarié, le manque et les deux preuves', () => {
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

    const page = comparisonPageModel(BEFORE, recalculatedFrom(after, BEFORE), DEMO_CATALOG);

    expect(page).toMatchObject({
      headline:
        'Yanis Morel est absent lundi. Lundi matin, poste Cariste : 2 sur 2 avant, 1 sur 2 après.',
      results: {
        summary: {
          before: { assignedPlaces: 50, requiredPlaces: 51 },
          after: { assignedPlaces: 49, requiredPlaces: 51 },
        },
        employees: [{ name: 'Yanis Morel', hours: { hoursLabel: '28 h → 21 h' } }],
        shortfalls: [
          { slotLabel: 'Lundi matin', summary: 'nouveau manque' },
          { slotLabel: 'Samedi matin', summary: 'manque déjà présent' },
        ],
      },
      proof: { before: { status: 'OPTIMAL' }, after: { status: 'OPTIMAL' } },
    });
  });

  it('BDD : aucun planning après : verdict, planning d’avant, avertissements, sans cause avancée', () => {
    const stricter = withRule(demoGeneration('20 h'), {
      id: 'DUREE_HEBDOMADAIRE_MAX',
      maximumMinutes: 1200,
    });
    const after = calculatedAt(
      withoutSchedule(withLongShiftWarning(stricter, 0), 'INFEASIBLE'),
      '14:25',
    );

    const page = comparisonPageModel(BEFORE, recalculatedFrom(after, BEFORE), DEMO_CATALOG);

    expect(page).toMatchObject({
      heading: {
        afterLabel: 'nouveau calcul à 14 h 25, lancé au plus près du planning d’avant',
      },
      verdicts: [
        'Calcul de 14 h 25 : aucun planning ne respecte les règles vérifiées avec ces données. Terminé en 1,8 s.',
      ],
      keptPlanning: 'Le planning d’avant, calculé à 14 h 02, reste affiché.',
      blockingNote: 'Trame n’indique pas encore quelle donnée bloque.',
      results: undefined,
      proof: {
        after: {
          status: 'INFEASIBLE',
          warnings: [
            'Matin : 8 h effectives pour 7 h au plus par jour, personne ne peut tenir ce créneau (1 jour)',
          ],
        },
      },
      inputs: { summary: '1 donnée diffère' },
    });
  });

  it('ne dit la note sur la donnée qui bloque que d’un calcul sans planning possible', () => {
    const after = calculatedAt(withoutSchedule(demoGeneration('délai'), 'UNKNOWN'), '14:31');

    const page = comparisonPageModel(BEFORE, recalculatedFrom(after, BEFORE), DEMO_CATALOG);

    expect(page?.verdicts).toEqual([
      'Calcul de 14 h 31 : délai atteint sans solution. En 30 s, le moteur n’a ni trouvé de planning, ni prouvé qu’il n’en existe pas.',
    ]);
    expect(page?.blockingNote).toBeUndefined();
  });

  it('BDD : un repos plus strict sans changement d’affectation', () => {
    const after = withRule(demoGeneration('repos'), {
      id: 'REPOS_QUOTIDIEN_MIN',
      minimumMinutes: 720,
    });

    const page = comparisonPageModel(BEFORE, recalculatedFrom(after, BEFORE), DEMO_CATALOG);

    expect(page).toMatchObject({
      verdicts: [],
      keptPlanning: undefined,
      blockingNote: undefined,
      inputs: { summary: '1 donnée diffère' },
      headline: 'Le repos quotidien minimal passe à 12 h. Aucune affectation ne change.',
      results: { unchangedAssignments: expect.stringContaining('Aucune affectation ne change') },
    });
  });

  it('BDD : un besoin réduit comble le manque et laisse les 50 affectations inchangées', () => {
    const after = demoGeneration(
      'besoin réduit',
      needsWith({ day: 5, slot: 'morning', position: 'forkliftDriver', required: 2 }),
    );

    const page = comparisonPageModel(BEFORE, after, DEMO_CATALOG);

    expect(page?.headline).toContain('Le besoin passe de 3 à 2 pour le poste Cariste');
    expect(page?.headline).toContain(
      'Aucune affectation ne change. Les 2 places sont désormais pourvues',
    );
    expect(page?.results?.unchanged).toHaveLength(50);
    expect(page?.results?.shortfalls).toEqual([]);
  });

  it('BDD : une durée hebdomadaire plus stricte affecte quatre créneaux', () => {
    const plan = planWithout(
      { person: 'hugo', day: 0, slot: 'afternoon', position: 'orderPicker' },
      { person: 'mehdi', day: 3, slot: 'afternoon', position: 'orderPicker' },
      { person: 'lucas', day: 4, slot: 'morning', position: 'receiver' },
      { person: 'sarah', day: 5, slot: 'morning', position: 'orderPicker' },
    );
    const after = withRule(demoGeneration('30 h', DEMO_NEEDS, plan), {
      id: 'DUREE_HEBDOMADAIRE_MAX',
      maximumMinutes: 1800,
    });

    const page = comparisonPageModel(BEFORE, after, DEMO_CATALOG);

    expect(page?.headline).toBe(
      'La durée hebdomadaire maximale passe à 30 h. 4 affectations sont retirées.',
    );
    expect(page?.results?.employees).toHaveLength(4);
    expect(page?.results?.shortfalls.at(-1)?.positionLines).toEqual([
      'Cariste : 1 place manquait déjà',
      'Préparateur de commandes : 1 nouvelle place non pourvue',
    ]);
  });

  it('BDD : mêmes données, même planning', () => {
    const page = comparisonPageModel(BEFORE, demoGeneration('même'), DEMO_CATALOG);

    expect(page?.headline).toBe(
      'Mêmes données pour les deux calculs. Aucune affectation ne change.',
    );
    expect(page?.results?.employees).toEqual([]);
  });

  it('BDD : plusieurs données changent, l’en-tête ne désigne aucune cause', () => {
    const needs = needsWith({ day: 5, slot: 'morning', position: 'forkliftDriver', required: 2 });
    const after = withRule(demoGeneration('repos et besoin', needs), {
      id: 'REPOS_QUOTIDIEN_MIN',
      minimumMinutes: 720,
    });

    const page = comparisonPageModel(BEFORE, after, DEMO_CATALOG);

    expect(page?.headline).toMatch(
      /^Plusieurs données ont changé\. Aucune affectation ne change\./,
    );
    expect(page?.results?.summary.after.requiredPlaces).toBe(50);
  });

  it('ne prépare aucune page pour deux semaines : le refus a son propre écran', () => {
    const nextWeek = { ...demoGeneration('semaine 51'), weekStartsOn: '2026-12-14' };

    expect(comparisonPageModel(BEFORE, nextWeek, DEMO_CATALOG)).toBeUndefined();
  });
});
