import {
  changedPositions,
  remainingShortfalls,
  slotShortfalls,
  type RemainingShortfall,
} from './coverage-changes';
import {
  DEMO_CATALOG,
  DEMO_NEEDS,
  DEMO_PLAN,
  demoGeneration,
  needsWith,
  planWithout,
  type Assignment,
  type Need,
} from './demo-week.fixture';
import { generationPair } from './generation-pair';

const YANIS_MONDAY: Assignment = {
  person: 'yanis',
  day: 0,
  slot: 'morning',
  position: 'forkliftDriver',
};
const H30_REMOVED: Assignment[] = [
  { person: 'hugo', day: 0, slot: 'afternoon', position: 'orderPicker' },
  { person: 'mehdi', day: 3, slot: 'afternoon', position: 'orderPicker' },
  { person: 'lucas', day: 4, slot: 'morning', position: 'receiver' },
  { person: 'sarah', day: 5, slot: 'morning', position: 'orderPicker' },
];
const SATURDAY_DRIVERS = { day: 5, slot: 'morning', position: 'forkliftDriver' } as const;

function compare(
  after: { needs?: readonly Need[]; plan?: readonly Assignment[] },
  before: { needs?: readonly Need[]; plan?: readonly Assignment[] } = {},
) {
  return generationPair(
    demoGeneration('avant', before.needs ?? DEMO_NEEDS, before.plan ?? DEMO_PLAN),
    demoGeneration('après', after.needs ?? DEMO_NEEDS, after.plan ?? DEMO_PLAN),
    DEMO_CATALOG,
  );
}

function labels(shortfalls: readonly RemainingShortfall[]) {
  return slotShortfalls(shortfalls).map((slot) => ({
    slot: slot.slotLabel,
    summary: slot.summary,
    positions: slot.positionLines,
  }));
}

describe('couverture : avant → après (US-095)', () => {
  it('BDD : une absence retire une affectation : le lundi matin passe en manque, le samedi matin l’était déjà', () => {
    const pair = compare({ plan: planWithout(YANIS_MONDAY) });

    expect(changedPositions(pair).map((position) => position.label)).toEqual([
      'Cariste · lundi matin : 2 sur 2 → 1 sur 2',
    ]);
    const shortfalls = remainingShortfalls(pair);
    expect(shortfalls).toEqual([
      expect.objectContaining({
        slotLabel: 'Lundi matin',
        positionName: 'Cariste',
        assigned: 1,
        required: 2,
        missing: 1,
        alreadyMissing: 0,
        newlyMissing: 1,
      }),
      expect.objectContaining({
        slotLabel: 'Samedi matin',
        positionName: 'Cariste',
        assigned: 2,
        required: 3,
        missing: 1,
        alreadyMissing: 1,
        newlyMissing: 0,
      }),
    ]);
    expect(labels(shortfalls)).toEqual([
      { slot: 'Lundi matin', summary: 'nouveau manque', positions: [] },
      { slot: 'Samedi matin', summary: 'manque déjà présent', positions: [] },
    ]);
  });

  it('BDD : un besoin réduit comble le manque du samedi matin', () => {
    const pair = compare({ needs: needsWith({ ...SATURDAY_DRIVERS, required: 2 }) });

    expect(changedPositions(pair).map((position) => position.label)).toEqual([
      'Cariste · samedi matin : 2 sur 3 → 2 sur 2',
    ]);
    expect(remainingShortfalls(pair)).toEqual([]);
  });

  it('BDD : une règle plus stricte laisse quatre places de plus sans personne ; le samedi matin nomme ses postes', () => {
    const pair = compare({ plan: planWithout(...H30_REMOVED) });

    expect(changedPositions(pair).map((position) => position.label)).toEqual([
      'Préparateur de commandes · lundi après-midi : 3 sur 3 → 2 sur 3',
      'Préparateur de commandes · jeudi après-midi : 3 sur 3 → 2 sur 3',
      'Réceptionnaire · vendredi matin : 1 sur 1 → 0 sur 1',
      'Préparateur de commandes · samedi matin : 2 sur 2 → 1 sur 2',
    ]);
    expect(labels(remainingShortfalls(pair))).toEqual([
      { slot: 'Lundi après-midi', summary: 'nouveau manque', positions: [] },
      { slot: 'Jeudi après-midi', summary: 'nouveau manque', positions: [] },
      { slot: 'Vendredi matin', summary: 'nouveau manque', positions: [] },
      {
        slot: 'Samedi matin',
        summary: undefined,
        positions: [
          'Cariste : 1 place manquait déjà',
          'Préparateur de commandes : 1 nouvelle place non pourvue',
        ],
      },
    ]);
  });

  it('BDD : mêmes données, même planning : aucune case ne change, le manque du samedi reste', () => {
    const pair = compare({});

    expect(changedPositions(pair)).toEqual([]);
    expect(labels(remainingShortfalls(pair))).toEqual([
      { slot: 'Samedi matin', summary: 'manque déjà présent', positions: [] },
    ]);
  });

  it('montre un besoin ajouté ou supprimé, compté 0 du côté où il n’existe pas', () => {
    const sundayReceiver: Need = { day: 6, slot: 'morning', position: 'receiver', required: 1 };
    const tuesdayDrivers = { day: 1, slot: 'afternoon', position: 'forkliftDriver' } as const;
    const pair = compare({
      needs: needsWith({ ...tuesdayDrivers, required: 0 }).concat(sundayReceiver),
      plan: planWithout({ person: 'ines', ...tuesdayDrivers }),
    });

    expect(changedPositions(pair).map((position) => position.label)).toEqual([
      'Cariste · mardi après-midi : 1 sur 1 → 0 sur 0',
      'Réceptionnaire · dimanche matin : 0 sur 0 → 0 sur 1',
    ]);
    expect(labels(remainingShortfalls(pair))).toEqual([
      { slot: 'Samedi matin', summary: 'manque déjà présent', positions: [] },
      { slot: 'Dimanche matin', summary: 'nouveau manque', positions: [] },
    ]);
  });

  it('compte une affectation au-delà du besoin sans en faire un manque', () => {
    const julienThursday: Assignment = {
      person: 'julien',
      day: 3,
      slot: 'afternoon',
      position: 'orderPicker',
    };
    const pair = compare({ plan: [...DEMO_PLAN, julienThursday] });

    expect(changedPositions(pair).map((position) => position.label)).toEqual([
      'Préparateur de commandes · jeudi après-midi : 3 sur 3 → 4 sur 3',
    ]);
    expect(remainingShortfalls(pair).map((shortfall) => shortfall.slotLabel)).toEqual([
      'Samedi matin',
    ]);
  });

  it('ne compte comme déjà présentes que les places qui manquaient avant sur ce poste', () => {
    const grown = compare({ needs: needsWith({ ...SATURDAY_DRIVERS, required: 4 }) });
    const reduced = compare(
      { needs: DEMO_NEEDS },
      { needs: needsWith({ ...SATURDAY_DRIVERS, required: 4 }) },
    );

    expect(labels(remainingShortfalls(grown))).toEqual([
      {
        slot: 'Samedi matin',
        summary: undefined,
        positions: ['Cariste : 1 place manquait déjà', 'Cariste : 1 nouvelle place non pourvue'],
      },
    ]);
    expect(labels(remainingShortfalls(reduced))).toEqual([
      { slot: 'Samedi matin', summary: 'manque déjà présent', positions: [] },
    ]);
  });

  it('accorde les libellés au nombre de places', () => {
    const lucasMonday: Assignment = {
      person: 'lucas',
      day: 0,
      slot: 'morning',
      position: 'receiver',
    };
    const fourDrivers = needsWith({ ...SATURDAY_DRIVERS, required: 4 });
    const saturdayPickers: Assignment[] = [
      { person: 'sarah', day: 5, slot: 'morning', position: 'orderPicker' },
      { person: 'chloe', day: 5, slot: 'morning', position: 'orderPicker' },
    ];

    const twoNew = compare({ plan: planWithout(YANIS_MONDAY, lucasMonday) });
    const twoAlready = compare({ needs: fourDrivers }, { needs: fourDrivers });
    const mixed = compare(
      { needs: fourDrivers, plan: planWithout(...saturdayPickers) },
      { needs: fourDrivers },
    );

    expect(labels(remainingShortfalls(twoNew))[0]).toEqual({
      slot: 'Lundi matin',
      summary: '2 nouveaux manques',
      positions: [],
    });
    expect(labels(remainingShortfalls(twoAlready))).toEqual([
      { slot: 'Samedi matin', summary: '2 manques déjà présents', positions: [] },
    ]);
    expect(labels(remainingShortfalls(mixed))).toEqual([
      {
        slot: 'Samedi matin',
        summary: undefined,
        positions: [
          'Cariste : 2 places manquaient déjà',
          'Préparateur de commandes : 2 nouvelles places non pourvues',
        ],
      },
    ]);
  });
});
