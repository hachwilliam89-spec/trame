import type { FileRefusal } from '@trame/web/demo/data-access';
import { checkFailureNotice, importFailureNotice, refusalNotice } from './import-messages';

describe('Messages de l’import (US-096)', () => {
  it.each<[FileRefusal, string]>([
    [{ kind: 'refused', reason: 'wrong-format' }, 'Seul le modèle Excel .xlsx est accepté'],
    [{ kind: 'refused', reason: 'too-large' }, 'dépasse la taille autorisée'],
    [{ kind: 'refused', reason: 'unreadable' }, 'n’a pas pu être lu'],
    [
      { kind: 'refused', reason: 'missing-sheet', sheet: 'Équipe' },
      'La feuille Équipe est absente',
    ],
    [
      { kind: 'refused', reason: 'missing-column', sheet: 'Absences', column: 'Jour' },
      'La colonne Jour est absente de la feuille Absences',
    ],
    [{ kind: 'refused', reason: 'unknown-version' }, 'Téléchargez le modèle actuel'],
  ])('Fichier non accepté : %o', (refusal, expected) => {
    const notice = refusalNotice(refusal, 'equipe.xlsx');

    expect(notice.tone).toBe('error');
    expect(notice.text).toContain('«\u00a0equipe.xlsx\u00a0»');
    expect(notice.text).toContain(expected);
  });

  it('Limite horaire : donne l’heure du prochain essai et rassure sur le scénario', () => {
    const notice = importFailureNotice({
      kind: 'quota',
      retryAfterSeconds: 600,
      retryAt: '2026-12-26T12:10:00.000Z',
    });

    expect(notice.tone).toBe('warning');
    expect(notice.title).toContain('limite d’imports et de retours au scénario initial');
    expect(notice.text).toMatch(/Votre scénario actuel est intact\. Réessayez à \d{2}:\d{2}\./);
  });

  it('distingue une panne pendant le contrôle et pendant l’import', () => {
    expect(checkFailureNotice({ kind: 'unavailable' }).title).toContain('contrôlé');
    expect(importFailureNotice({ kind: 'unavailable' }).title).toContain('importée');
  });
});
