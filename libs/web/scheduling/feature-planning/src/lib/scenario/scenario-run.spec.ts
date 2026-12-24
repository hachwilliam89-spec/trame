import type { AttemptMessage } from '../planning-status';
import { modificationCountLabel, scenarioRun, staleMessage, type RunFacts } from './scenario-run';

const proposed: AttemptMessage = {
  tone: 'neutral',
  text: 'Planning proposé.',
  action: undefined,
  actionLabel: undefined,
};
const facts: RunFacts = {
  message: proposed,
  hasSchedule: true,
  isCalculating: false,
  isSaving: false,
  isOverQuota: false,
  hasNeeds: true,
  modificationCount: 2,
};

describe('Bouton Optimiser et planning à recalculer (US-094)', () => {
  it('BDD : optimise dès qu’une modification est enregistrée', () => {
    expect(scenarioRun(facts)).toEqual({
      label: 'Optimiser',
      canRun: true,
      note: 'Le moteur recalcule en changeant le moins d’affectations possible.',
      outcome: '',
    });
  });

  it('BDD : quota de calculs atteint, le bouton attend et les modifications restent (US-021)', () => {
    const message: AttemptMessage = { ...proposed, tone: 'warning', text: 'Limite atteinte.' };

    expect(scenarioRun({ ...facts, message, isOverQuota: true })).toEqual({
      label: 'Optimiser',
      canRun: false,
      note: 'Le bouton reviendra dès que la limite sera levée.',
      outcome: 'Limite atteinte. Vos modifications sont conservées.',
    });
  });

  it('BDD : rien à recalculer, le bouton est indisponible et dit pourquoi', () => {
    expect(scenarioRun({ ...facts, modificationCount: 0 })).toMatchObject({
      canRun: false,
      note: 'Modifiez une donnée pour relancer le moteur.',
    });
  });

  it('BDD : sans aucun besoin, le bouton est indisponible, avec son motif', () => {
    expect(scenarioRun({ ...facts, hasNeeds: false })).toMatchObject({
      canRun: false,
      note: 'Aucun besoin à couvrir cette semaine : ajoutez-en au moins un pour relancer le moteur.',
    });
  });

  it('attend la fin d’un enregistrement avant de calculer', () => {
    expect(scenarioRun({ ...facts, isSaving: true })).toMatchObject({
      canRun: false,
      note: 'Enregistrement en cours…',
    });
  });

  it('BDD : pendant le calcul, annonce que les réglages reprendront', () => {
    const running = { ...proposed, text: 'Calcul en cours…' };

    expect(scenarioRun({ ...facts, message: running, isCalculating: true })).toEqual({
      label: 'Calcul en cours…',
      canRun: false,
      note: 'Les réglages reprennent dès la fin du calcul.',
      outcome: '',
    });
  });

  it('garde la reprise d’un suivi coupé à portée du panneau', () => {
    const interrupted: AttemptMessage = {
      tone: 'warning',
      text: 'Le suivi du calcul s’est interrompu.',
      action: 'resume',
      actionLabel: 'Reprendre le suivi',
    };

    expect(scenarioRun({ ...facts, message: interrupted, isCalculating: true })).toEqual({
      label: 'Reprendre le suivi',
      canRun: true,
      note: 'Le suivi du calcul s’est interrompu.',
      outcome: '',
    });
  });

  it('BDD : dit l’issue d’un calcul sans planning et que les modifications sont conservées', () => {
    const failed: AttemptMessage = {
      tone: 'verdict',
      text: 'Aucun planning ne respecte les règles.',
      action: 'generate',
      actionLabel: 'Relancer le calcul',
    };

    expect(scenarioRun({ ...facts, message: failed })).toMatchObject({
      label: 'Optimiser',
      canRun: true,
      outcome: 'Aucun planning ne respecte les règles. Vos modifications sont conservées.',
    });
  });

  it('propose de générer le premier planning sans attendre de modification', () => {
    expect(scenarioRun({ ...facts, hasSchedule: false, modificationCount: 0 })).toMatchObject({
      label: 'Générer le planning',
      canRun: true,
    });
  });

  it('compte les modifications depuis le calcul affiché', () => {
    expect(modificationCountLabel(0, '14 h 02')).toBe(
      'Aucune modification depuis le calcul de 14 h 02',
    );
    expect(modificationCountLabel(1, '14 h 02')).toBe('1 modification depuis le calcul de 14 h 02');
    expect(modificationCountLabel(3, '14 h 02')).toBe(
      '3 modifications depuis le calcul de 14 h 02',
    );
    expect(modificationCountLabel(0, undefined)).toBe('Aucun planning calculé pour cette semaine');
  });

  it('BDD : marque le planning affiché « À recalculer »', () => {
    expect(staleMessage(facts, '14 h 02')).toEqual({
      tone: 'verdict',
      text: 'À recalculer. Ce planning date de 14 h 02, avant vos 2 modifications.',
      action: 'generate',
      actionLabel: 'Optimiser',
    });
    expect(staleMessage({ ...facts, modificationCount: 1 }, '14 h 02').text).toBe(
      'À recalculer. Ce planning date de 14 h 02, avant votre modification.',
    );
    expect(staleMessage({ ...facts, hasNeeds: false }, '14 h 02').action).toBeUndefined();
  });
});
