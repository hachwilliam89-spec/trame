import type { BubbleSide } from './bubble-placement';
import type { EmptyPlaces, MissionResult, Replacement } from './mission';

export type GuideStep = 'welcome' | 'gaps' | 'open-scenario' | 'declare' | 'calculate' | 'result';
export type Guess = 'yes' | 'no';

/** Les éléments que le guide montre : l'attribut `data-guide` des pages les désigne. */
export type GuideTarget =
  'missing-places' | 'open-scenario' | 'declare-absence' | 'calculate' | 'comparison-headline';

export interface GuideFacts {
  employee: { firstName: string; lastName: string };
  emptyPlaces: EmptyPlaces[];
  missionDay: string;
  /** `failed` : la page explique pourquoi aucun nouveau planning n'est arrivé. */
  calculation: 'ready' | 'running' | 'failed';
  guess?: Guess;
  result?: MissionResult;
}

export interface TextPart {
  text: string;
  isStrong?: boolean;
}

/** `next` passe à la bulle suivante, `restart` recommence la mission, `leave` ferme le guide. */
export interface BubbleAction {
  kind: 'next' | 'restart' | 'leave';
  label: string;
}

/** Tout ce qu'une bulle affiche. */
export interface BubbleContent {
  /** De 1 à 5 ; absent sur l'accueil. */
  stepNumber?: number;
  title: string;
  paragraphs: TextPart[][];
  /** Le seul geste attendu dans la page : la bulle n'a alors pas de bouton « Suivant ». */
  instruction?: { verb: string; control: string };
  asksGuess: boolean;
  /** Quand il y en a deux, la seconde est mise en avant. */
  actions: BubbleAction[];
  target?: GuideTarget;
  side: BubbleSide;
}

export const STEP_COUNT = 5;

const LEAVE: BubbleAction = { kind: 'leave', label: 'Quitter le guide' };
const WEEKDAY = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', timeZone: 'UTC' });

const CONTENTS: Record<GuideStep, (facts: GuideFacts) => BubbleContent> = {
  welcome,
  gaps,
  'open-scenario': openScenario,
  declare,
  calculate,
  result,
};

export function bubbleContent(step: GuideStep, facts: GuideFacts): BubbleContent {
  return CONTENTS[step](facts);
}

function welcome({ employee }: GuideFacts): BubbleContent {
  return {
    title: 'Il manque quelqu’un mardi !',
    paragraphs: [
      plain(
        `${employee.firstName} ${employee.lastName}, cariste, ne pourra pas venir. Un cariste ` +
          'conduit un chariot élévateur : il faut un permis spécial, le CACES, pour prendre sa place.',
      ),
      plain('Trouvez une solution, en 5 étapes et environ une minute.'),
    ],
    asksGuess: false,
    actions: [
      { kind: 'leave', label: 'Non merci' },
      { kind: 'next', label: 'Commencer' },
    ],
    side: 'below',
  };
}

function gaps({ emptyPlaces, missionDay }: GuideFacts): BubbleContent {
  const isDayComplete = emptyPlaces.every(({ date }) => date !== missionDay);
  const ending = isDayComplete ? '. Mardi, tout le monde est à son poste.' : '.';
  return {
    stepNumber: 1,
    title: 'Regardez ce qui manque',
    paragraphs: [
      [
        {
          text: 'Trame a réparti l’équipe sur la semaine. Ici, vous voyez les places restées vides : ',
        },
        { text: emptyPlacesLabel(emptyPlaces), isStrong: true },
        { text: ending },
      ],
    ],
    asksGuess: false,
    actions: [LEAVE, { kind: 'next', label: 'Suivant' }],
    target: 'missing-places',
    side: 'below',
  };
}

function openScenario(): BubbleContent {
  return {
    stepNumber: 2,
    title: 'Annoncez l’imprévu',
    paragraphs: [plain('C’est ici que vous dites à Trame ce qui change.')],
    instruction: { verb: 'Cliquez sur', control: 'Modifier le scénario' },
    asksGuess: false,
    actions: [LEAVE],
    target: 'open-scenario',
    side: 'below',
  };
}

function declare({ employee }: GuideFacts): BubbleContent {
  return {
    stepNumber: 3,
    title: 'Déclarez l’absence',
    paragraphs: [
      plain(`La fiche est déjà remplie : ${employee.firstName} ${employee.lastName}, mardi.`),
    ],
    instruction: { verb: 'Cliquez sur', control: 'Déclarer l’absence' },
    asksGuess: false,
    actions: [LEAVE],
    target: 'declare-absence',
    side: 'left',
  };
}

function calculate({ calculation, employee }: GuideFacts): BubbleContent {
  const base = {
    stepNumber: 4,
    actions: [LEAVE],
    target: 'calculate' as const,
    side: 'left' as const,
  };
  if (calculation === 'running') {
    return {
      ...base,
      title: 'Trame cherche…',
      paragraphs: [plain('Le nouveau planning arrive dans quelques secondes.')],
      asksGuess: false,
    };
  }
  if (calculation === 'failed') {
    return {
      ...base,
      title: 'Pas de nouveau planning',
      paragraphs: [
        plain(
          'Le message de la page vous dit pourquoi. Vous pouvez réessayer dès que le bouton le ' +
            'permet, ou quitter le guide : votre scénario est gardé.',
        ),
      ],
      asksGuess: false,
    };
  }
  return {
    ...base,
    title: 'Laissez Trame chercher',
    paragraphs: [
      plain(
        `Trame va chercher qui peut prendre la place de ${employee.firstName}, en respectant les ` +
          'repos, les durées et les permis. À votre avis, va-t-il trouver ?',
      ),
    ],
    instruction: { verb: 'Cliquez sur', control: 'Optimiser' },
    asksGuess: true,
  };
}

function result({ result: found, guess }: GuideFacts): BubbleContent {
  const emptyCount = found?.emptyForkliftPlaces ?? 0;
  const replacements = found?.replacements ?? [];
  const isComplete = emptyCount === 0;
  const verdict = isComplete ? completeVerdict(replacements) : incompleteVerdict(emptyCount);
  return {
    stepNumber: 5,
    title: isComplete ? 'Mission réussie !' : 'Mardi reste incomplet',
    paragraphs: [
      [...verdict, { text: guessVerdict(guess, isComplete) }],
      plain('Plus bas, vous trouverez le détail de chaque changement.'),
    ],
    asksGuess: false,
    actions: [
      { kind: 'restart', label: 'Recommencer' },
      { kind: 'leave', label: 'Terminer' },
    ],
    target: 'comparison-headline',
    side: 'below-end',
  };
}

function completeVerdict(replacements: Replacement[]): TextPart[] {
  const changes = replacements.map(replacementLabel).join(', ');
  const explanation = changes === '' ? '' : ` ${changes}.`;
  return [{ text: 'Mardi est de nouveau complet.', isStrong: true }, { text: explanation }];
}

function incompleteVerdict(count: number): TextPart[] {
  const places = count === 1 ? '1 place de cariste vide' : `${count} places de cariste vides`;
  return [
    { text: `Il reste ${places} mardi.`, isStrong: true },
    { text: ' Trame préfère vous le dire plutôt que d’oublier un repos ou un permis.' },
  ];
}

function guessVerdict(guess: Guess | undefined, hasFound: boolean): string {
  if (guess === undefined) return '';
  const isRight = (guess === 'yes') === hasFound;
  return isRight ? ' Vous aviez vu juste.' : ' Vous aviez parié le contraire.';
}

/** `Camille passe au matin`, `Inès prend l’après-midi`. */
function replacementLabel({ firstName, shiftLabel, isMove }: Replacement): string {
  const shiftName = shiftLabel.toLowerCase();
  const startsWithVowel = /^[aeiouyéèêàâîô]/.test(shiftName);
  if (isMove) return `${firstName} passe ${startsWithVowel ? 'à l’' : 'au '}${shiftName}`;
  return `${firstName} prend ${startsWithVowel ? 'l’' : 'le '}${shiftName}`;
}

/** `une seule, samedi matin`, `3 dans la semaine` ou `aucune`. */
function emptyPlacesLabel(places: EmptyPlaces[]): string {
  let total = 0;
  for (const { count } of places) total += count;
  const first = places.at(0);
  if (first === undefined) return 'aucune';
  if (total > 1) return `${total} dans la semaine`;
  const day = WEEKDAY.format(new Date(`${first.date}T00:00:00Z`));
  return `une seule, ${day} ${first.shiftLabel.toLowerCase()}`;
}

function plain(text: string): TextPart[] {
  return [{ text }];
}

/** L'étape en une phrase, pour l'annonce aux lecteurs d'écran. */
export function stepSummary(content: BubbleContent): string {
  const { stepNumber, title, paragraphs, instruction } = content;
  const position = stepNumber === undefined ? '' : `Étape ${stepNumber} sur ${STEP_COUNT}. `;
  const body = paragraphs.map((parts) => parts.map(({ text }) => text).join('')).join(' ');
  const gesture = instruction === undefined ? '' : ` ${instruction.verb} ${instruction.control}.`;
  return `${position}${title}${/[!…]$/.test(title) ? '' : '.'} ${body}${gesture}`;
}
