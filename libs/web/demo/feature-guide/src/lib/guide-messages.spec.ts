import { type BubbleContent, bubbleContent, type GuideFacts } from './guide-messages';

const facts: GuideFacts = {
  employee: { firstName: 'Yanis', lastName: 'Morel' },
  emptyPlaces: [{ date: '2027-01-02', shiftLabel: 'Matin', count: 1 }],
  missionDay: '2026-12-29',
  calculation: 'ready',
};

const success = {
  emptyForkliftPlaces: 0,
  replacements: [
    { firstName: 'Camille', shiftLabel: 'Matin', isMove: true },
    { firstName: 'Inès', shiftLabel: 'Après-midi', isMove: false },
  ],
};

function textOf(content: BubbleContent): string {
  return content.paragraphs.map((parts) => parts.map(({ text }) => text).join('')).join(' ');
}

describe('Textes du guide', () => {
  it('annonce l’absence du cariste et explique le permis', () => {
    const welcome = bubbleContent('welcome', facts);

    expect(welcome.title).toBe('Il manque quelqu’un mardi !');
    expect(textOf(welcome)).toContain('Yanis Morel, cariste, ne pourra pas venir.');
    expect(welcome.actions.map(({ label }) => label)).toEqual(['Non merci', 'Commencer']);
  });

  it('montre la place vide telle qu’elle est dans le planning', () => {
    const content = textOf(bubbleContent('gaps', facts));

    expect(content).toContain('une seule, samedi matin. Mardi, tout le monde est à son poste.');
  });

  it('compte plusieurs places vides, sans dire que mardi est complet s’il ne l’est pas', () => {
    const emptyPlaces = [
      { date: '2026-12-29', shiftLabel: 'Matin', count: 1 },
      { date: '2027-01-02', shiftLabel: 'Matin', count: 2 },
    ];

    const content = textOf(bubbleContent('gaps', { ...facts, emptyPlaces }));

    expect(content).toContain('3 dans la semaine.');
    expect(content).not.toContain('Mardi, tout le monde');
  });

  it('demande un pronostic et un seul geste avant le calcul', () => {
    const content = bubbleContent('calculate', facts);

    expect(content.asksGuess).toBe(true);
    expect(content.instruction).toEqual({ verb: 'Cliquez sur', control: 'Optimiser' });
  });

  it('ne demande aucun geste pendant le calcul', () => {
    const content = bubbleContent('calculate', { ...facts, calculation: 'running' });

    expect(content.instruction).toBeUndefined();
    expect(content.asksGuess).toBe(false);
  });

  it('BDD « Calcul impossible » : propose de réessayer ou de quitter', () => {
    const content = bubbleContent('calculate', { ...facts, calculation: 'failed' });

    expect(textOf(content)).toContain('réessayer');
    expect(content.actions).toEqual([{ kind: 'leave', label: 'Quitter le guide' }]);
  });

  it('BDD « Accomplir la mission » : la dernière bulle dit qui remplace l’absent', () => {
    const content = bubbleContent('result', { ...facts, result: success });

    expect(content.title).toBe('Mission réussie !');
    expect(textOf(content)).toContain(
      'Mardi est de nouveau complet. Camille passe au matin, Inès prend l’après-midi.',
    );
  });

  it('BDD « Pronostic » : dit s’il avait vu juste, et n’en parle pas sans réponse', () => {
    const right = bubbleContent('result', { ...facts, result: success, guess: 'yes' });
    const wrong = bubbleContent('result', { ...facts, result: success, guess: 'no' });
    const none = bubbleContent('result', { ...facts, result: success });

    expect(textOf(right)).toContain('Vous aviez vu juste.');
    expect(textOf(wrong)).toContain('Vous aviez parié le contraire.');
    expect(textOf(none)).not.toContain('Vous aviez');
  });

  it('BDD « Aucun remplaçant trouvé » : compte les places vides, sans crier victoire', () => {
    const result = { emptyForkliftPlaces: 1, replacements: [] };

    const content = bubbleContent('result', { ...facts, result, guess: 'no' });

    expect(content.title).not.toContain('réussie');
    expect(textOf(content)).toContain('Il reste 1 place de cariste vide mardi.');
    expect(textOf(content)).toContain('Vous aviez vu juste.');
  });
});
