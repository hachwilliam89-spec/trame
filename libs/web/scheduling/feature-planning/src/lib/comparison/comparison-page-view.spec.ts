import { comparisonHeading, comparisonPageModel } from './comparison-page-view';
import { DEMO_CATALOG, demoGeneration } from './demo-week.fixture';
import {
  calculatedAt,
  recalculatedFrom,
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
      warnings: [
        'Matin : 8 h effectives pour 7 h au plus par jour, personne ne peut tenir ce créneau (1 jour)',
      ],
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

  it('avec deux plannings, sans verdict d’échec : la modification seule, en attendant le reste', () => {
    const after = withRule(demoGeneration('repos'), {
      id: 'REPOS_QUOTIDIEN_MIN',
      minimumMinutes: 720,
    });

    const page = comparisonPageModel(BEFORE, recalculatedFrom(after, BEFORE), DEMO_CATALOG);

    expect(page).toMatchObject({
      verdicts: [],
      keptPlanning: undefined,
      blockingNote: undefined,
      warnings: [],
      inputs: { summary: '1 donnée diffère' },
    });
  });

  it('ne prépare aucune page pour deux semaines : le refus a son propre écran', () => {
    const nextWeek = { ...demoGeneration('semaine 51'), weekStartsOn: '2026-12-14' };

    expect(comparisonPageModel(BEFORE, nextWeek, DEMO_CATALOG)).toBeUndefined();
  });
});
