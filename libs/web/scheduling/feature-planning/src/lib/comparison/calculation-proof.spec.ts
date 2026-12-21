import type { ScheduleGenerationV1 } from '@trame/shared/contracts/scheduling';
import { calculationProof } from './calculation-proof';
import { DEMO_CATALOG, dateOf, demoGeneration, templateId } from './demo-week.fixture';
import {
  calculatedAt,
  cancelled,
  feasible,
  recalculatedFrom,
  unfinished,
  withExcluded,
  withLongShiftWarning,
  withRule,
  withoutSchedule,
} from './demo-week-changes.fixture';
import { generationPair } from './generation-pair';

const BEFORE = demoGeneration('avant');

/** `after` recalculé au plus près de `reference`, la génération d'avant par défaut. */
function pairOf(after: ScheduleGenerationV1, reference: ScheduleGenerationV1 = BEFORE) {
  return generationPair(BEFORE, recalculatedFrom(after, reference), DEMO_CATALOG);
}

function changedRules(proof: ReturnType<typeof calculationProof>): string[] {
  return proof.rules.filter((rule) => rule.changed).map((rule) => rule.label);
}

describe('preuve du calcul (US-095)', () => {
  it('BDD : preuve du calcul : statut et portée, durée, heure de fin, mode et règles vérifiées', () => {
    const after = calculatedAt(
      withRule(demoGeneration('repos'), { id: 'REPOS_QUOTIDIEN_MIN', minimumMinutes: 720 }),
      '14:09',
    );
    const pair = generationPair(BEFORE, recalculatedFrom(after, BEFORE), DEMO_CATALOG);

    const before = calculationProof(pair, 'before');
    const proven = calculationProof(pair, 'after');

    expect({ ...before, rules: before.rules.length }).toEqual({
      status: 'OPTIMAL',
      verdict: 'Meilleur résultat possible : c’est le maximum avec les 7 règles',
      scope: 'Aucun planning qui respecte les règles vérifiées ne pourvoit plus de places',
      durationLabel: '1,8 s',
      finishedLabel: 'jeudi 10 décembre à 14 h 02',
      modeLabel: 'Calcul complet',
      rules: 7,
      warnings: [],
      excluded: [],
      shortId: 'avant',
    });
    expect(proven.scope).toBe(
      'Aucun planning qui respecte les règles vérifiées ne pourvoit plus de places ; au plus près du planning de 14 h 02, aucun n’en change moins à couverture égale',
    );
    expect(proven.modeLabel).toBe('Au plus près du planning de 14 h 02');
    expect(proven.finishedLabel).toBe('jeudi 10 décembre à 14 h 09');
    expect(proven.rules).toHaveLength(7);
    expect(changedRules(before)).toEqual(['Repos quotidien d’au moins 11 h consécutives']);
    expect(changedRules(proven)).toEqual(['Repos quotidien d’au moins 12 h consécutives']);
  });

  it('BDD : planning trouvé sans preuve d’optimum : un meilleur peut exister', () => {
    const proof = calculationProof(pairOf(feasible(demoGeneration('trouvé'))), 'after');

    expect(proof.status).toBe('FEASIBLE');
    expect(proof.scope).toBe(
      'Planning trouvé, un meilleur peut exister : la limite de 30 s a été atteinte avant la preuve',
    );
    expect(proof.verdict).toBe(proof.scope);
    expect(proof.scope).not.toContain('ne pourvoit plus de places');
  });

  it('nomme une référence qui n’est pas l’autre génération comparée', () => {
    const proof = calculationProof(
      pairOf(demoGeneration('après'), demoGeneration('veille')),
      'after',
    );

    expect(proof.modeLabel).toBe('Au plus près de son planning de référence');
    expect(proof.scope).toBe(
      'Aucun planning qui respecte les règles vérifiées ne pourvoit plus de places ; au plus près de son planning de référence, aucun n’en change moins à couverture égale',
    );
  });

  it('dit la portée d’un calcul sans planning ou sans réponse du moteur', () => {
    const outcomes = [
      withoutSchedule(demoGeneration('contradiction'), 'INFEASIBLE'),
      withoutSchedule(demoGeneration('délai'), 'UNKNOWN'),
      cancelled(demoGeneration('annulé')),
      unfinished(demoGeneration('en cours'), 'RUNNING'),
      unfinished(demoGeneration('en échec'), 'FAILED'),
    ];

    const proofs = outcomes.map((after) => calculationProof(pairOf(after), 'after'));

    expect(proofs.map((proof) => [proof.status, proof.verdict, proof.durationLabel])).toEqual([
      ['INFEASIBLE', 'Aucun planning ne respecte les règles vérifiées avec ces données', '1,8 s'],
      [
        'UNKNOWN',
        'Délai atteint sans solution : en 30 s, le moteur n’a ni trouvé de planning, ni prouvé qu’il n’en existe pas',
        '1,8 s',
      ],
      ['CANCELLED', 'Le calcul a été annulé', '1,8 s'],
      ['RUNNING', 'Calcul en cours', ''],
      ['FAILED', 'Le calcul n’a pas pu aboutir', ''],
    ]);
    expect(proofs.map((proof) => proof.rules.length)).toEqual([7, 7, 7, 0, 0]);
  });

  it('nomme les avertissements du calcul, un par créneau type, et les salariés hors du calcul', () => {
    const shifts = BEFORE.problem.shifts;
    const tuesdayMorning = shifts.findIndex(
      (shift) => shift.date === dateOf(1) && shift.shiftTemplateId === templateId('morning'),
    );
    const warned = withLongShiftWarning(withLongShiftWarning(demoGeneration('après'), 0), 1);
    const after = withExcluded(
      withLongShiftWarning(warned, tuesdayMorning),
      'julien',
      'ABSENCE_VALUATION_TO_DEFINE',
    );

    const proof = calculationProof(pairOf(after), 'after');

    expect(proof.warnings).toEqual([
      'Matin : 8 h effectives pour 7 h au plus par jour, personne ne peut tenir ce créneau (2 jours)',
    ]);
    expect(proof.excluded).toEqual(['Julien Faure : durée d’absence à définir']);
  });
});
