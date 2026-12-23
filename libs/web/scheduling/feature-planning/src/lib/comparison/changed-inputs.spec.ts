import type { ScheduleGenerationV1 } from '@trame/shared/contracts/scheduling';
import type { PlanningCatalog } from '@trame/web/scheduling/data-access';
import { inputChanges, type ChangedInput } from './changed-inputs';
import {
  DEMO_CATALOG,
  DEMO_NEEDS,
  DEMO_PLAN,
  FORKLIFT_LICENCE,
  demoGeneration,
  needsWith,
  personId,
  planWithout,
  type Assignment,
} from './demo-week.fixture';
import {
  hours,
  recalculatedFrom,
  wholeDays,
  withAbsence,
  withBreakMoved,
  withContract,
  withExcluded,
  withLicenceExpiring,
  withLongerSlot,
  withRequiredSkills,
  withRule,
  withoutBreaks,
  withoutEmployee,
  withoutPause,
  withoutRule,
} from './demo-week-changes.fixture';
import { generationPair } from './generation-pair';

const BEFORE = demoGeneration('avant');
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

/** Les données qui diffèrent quand `after` est recalculé depuis `before`. */
function compare(
  before: ScheduleGenerationV1,
  after: ScheduleGenerationV1,
  catalog: PlanningCatalog = DEMO_CATALOG,
) {
  return inputChanges(generationPair(before, recalculatedFrom(after, before), catalog));
}

function changesTo(after: ScheduleGenerationV1, catalog: PlanningCatalog = DEMO_CATALOG) {
  return compare(BEFORE, after, catalog);
}

/** `[titre, « sujet : changement »]`, la forme des scénarios. */
function lines(items: readonly ChangedInput[]) {
  return items.map((item) => [item.title, `${item.subject} : ${item.change}`]);
}

function absenceOfYanis(): ScheduleGenerationV1 {
  const after = recalculatedFrom(
    demoGeneration('absence', DEMO_NEEDS, planWithout(YANIS_MONDAY)),
    BEFORE,
  );
  return withAbsence(after, 'yanis', wholeDays(0), 420);
}

/** Yanis Morel absent sur cette période, valorisée d'après ce planning de référence. */
function yanisAbsentFrom(
  label: string,
  reference: ScheduleGenerationV1,
  period = wholeDays(0),
): ScheduleGenerationV1 {
  const generation = demoGeneration(label, DEMO_NEEDS, planWithout(YANIS_MONDAY));
  return withAbsence(recalculatedFrom(generation, reference), 'yanis', period, 420);
}

describe('données modifiées entre deux calculs (US-095)', () => {
  it('BDD : une absence : « Yanis Morel, absent le lun. 7 (journée) : 7 h retranchées de son minimum »', () => {
    const inputs = changesTo(absenceOfYanis());

    expect(inputs.summary).toBe('1 donnée diffère');
    expect(inputs.items).toEqual([
      {
        nature: 'added',
        title: 'Absence ajoutée',
        subject: 'Yanis Morel, absent le lun. 7 (journée)',
        headline: 'Yanis Morel est absent lundi.',
        change: '7 h retranchées de son minimum',
        detail: 'd’après le planning de 14 h 02',
      },
    ]);
  });

  it('BDD : un besoin réduit : « Cariste · samedi 12 matin : 3 → 2 »', () => {
    const inputs = changesTo(
      demoGeneration(
        'besoin',
        needsWith({ day: 5, slot: 'morning', position: 'forkliftDriver', required: 2 }),
      ),
    );

    expect(lines(inputs.items)).toEqual([['Besoin modifié', 'Cariste · samedi 12 matin : 3 → 2']]);
  });

  it('BDD : une valeur plus stricte : « Repos quotidien : 11 h → 12 h »', () => {
    const inputs = changesTo(
      withRule(demoGeneration('repos'), { id: 'REPOS_QUOTIDIEN_MIN', minimumMinutes: 720 }),
    );

    expect(lines(inputs.items)).toEqual([['Règle modifiée', 'Repos quotidien : 11 h → 12 h']]);
  });

  it('BDD : une règle plus stricte : « Durée hebdomadaire maximale : 48 h → 30 h »', () => {
    const inputs = changesTo(
      withRule(demoGeneration('30 h', DEMO_NEEDS, planWithout(...H30_REMOVED)), {
        id: 'DUREE_HEBDOMADAIRE_MAX',
        maximumMinutes: 1800,
      }),
    );

    expect(lines(inputs.items)).toEqual([
      ['Règle modifiée', 'Durée hebdomadaire maximale : 48 h → 30 h'],
    ]);
  });

  it('BDD : mêmes données, même planning : « Mêmes données pour les deux calculs »', () => {
    const inputs = changesTo(demoGeneration('même'));

    expect(inputs.items).toEqual([]);
    expect(inputs.summary).toBe('Mêmes données pour les deux calculs');
  });

  it('BDD : relecture fidèle : du site, la comparaison ne lit que les noms', () => {
    const renamed = {
      ...DEMO_CATALOG,
      employees: DEMO_CATALOG.employees.map((employee) =>
        employee.id === personId('yanis') ? { ...employee, lastName: 'Morel-Petit' } : employee,
      ),
    } as PlanningCatalog;
    const gone = {
      ...DEMO_CATALOG,
      employees: DEMO_CATALOG.employees.filter((employee) => employee.id !== personId('yanis')),
    } as PlanningCatalog;

    const current = changesTo(absenceOfYanis()).items[0];
    const afterRenaming = changesTo(absenceOfYanis(), renamed).items[0];
    const afterLeaving = changesTo(absenceOfYanis(), gone).items[0];

    expect(afterRenaming).toEqual({
      ...current,
      subject: 'Yanis Morel-Petit, absent le lun. 7 (journée)',
      headline: 'Yanis Morel-Petit est absent lundi.',
    });
    expect(afterLeaving).toEqual({
      ...current,
      subject: 'Salarié retiré du site, absent le lun. 7 (journée)',
      headline: 'Salarié retiré du site est absent lundi.',
    });
  });

  it('dit la période d’une absence : une plage horaire, plusieurs jours, une absence retirée', () => {
    const partial = changesTo(
      withAbsence(demoGeneration('après'), 'julien', hours(2, '08:00', '12:00'), 240),
    );
    const days = changesTo(withAbsence(demoGeneration('après'), 'julien', wholeDays(1, 3), 1260));
    const removed = inputChanges(
      generationPair(
        withAbsence(BEFORE, 'julien', wholeDays(1), 420),
        recalculatedFrom(demoGeneration('après'), BEFORE),
        DEMO_CATALOG,
      ),
    );

    expect(lines(partial.items)).toEqual([
      [
        'Absence ajoutée',
        'Julien Faure, absent le mer. 9, 08 h–12 h : 4 h retranchées de son minimum',
      ],
    ]);
    expect(lines(days.items)).toEqual([
      [
        'Absence ajoutée',
        'Julien Faure, absent du mar. 8 au jeu. 10 : 21 h retranchées de son minimum',
      ],
    ]);
    expect(lines(removed.items)).toEqual([
      [
        'Absence retirée',
        'Julien Faure, plus absent le mar. 8 (journée) : aucune heure retranchée de son minimum, 7 h avant',
      ],
    ]);
  });

  it('décrit une absence prolongée par ses périodes d’avant et d’après, sans se contredire', () => {
    const earlier = demoGeneration('matin');
    const before = yanisAbsentFrom('avant', earlier);
    const after = yanisAbsentFrom('prolongée', earlier, wholeDays(0, 1));

    expect(compare(before, after).items).toEqual([
      {
        nature: 'changed',
        title: 'Absence modifiée',
        subject: 'Yanis Morel, absent le lun. 7 (journée) → du lun. 7 au mar. 8',
        change: '7 h retranchées de son minimum',
        detail: 'd’après un planning de référence',
      },
    ]);
  });

  it('dit une absence revalorisée d’après un autre planning de référence, à minutes égales', () => {
    const before = yanisAbsentFrom('avant', demoGeneration('matin'));
    const fromBefore = yanisAbsentFrom('absence', before);
    const fromAnother = yanisAbsentFrom('absence', demoGeneration('veille'));

    expect(compare(before, fromBefore).items).toEqual([
      {
        nature: 'changed',
        title: 'Absence revalorisée',
        subject: 'Yanis Morel, absent le lun. 7 (journée)',
        change: '7 h retranchées de son minimum',
        detail: 'd’après un planning de référence → d’après le planning de 14 h 02',
      },
    ]);
    expect(compare(before, fromAnother).items.map((item) => item.detail)).toEqual([
      'd’après un planning de référence → d’après un autre planning de référence',
    ]);
  });

  it('montre un besoin ajouté ou supprimé, et accorde le décompte', () => {
    const sundayReceiver = { day: 6, slot: 'morning', position: 'receiver', required: 1 } as const;
    const tuesdayDrivers = { day: 1, slot: 'afternoon', position: 'forkliftDriver' } as const;

    const inputs = changesTo(
      demoGeneration(
        'après',
        needsWith({ ...tuesdayDrivers, required: 0 }).concat(sundayReceiver),
        planWithout({ person: 'ines', ...tuesdayDrivers }),
      ),
    );

    expect(lines(inputs.items)).toEqual([
      ['Besoin supprimé', 'Cariste · mardi 8 après-midi : 1 → 0'],
      ['Besoin ajouté', 'Réceptionnaire · dimanche 13 matin : 0 → 1'],
    ]);
    expect(inputs.summary).toBe('2 données diffèrent');
  });

  it('dit une habilitation exigée par le poste, ajoutée ou retirée', () => {
    const removed = changesTo(withRequiredSkills(demoGeneration('après'), 'forkliftDriver', []));
    const added = changesTo(
      withRequiredSkills(demoGeneration('après'), 'receiver', [FORKLIFT_LICENCE]),
    );

    expect(removed.items).toEqual([
      {
        nature: 'removed',
        title: 'Habilitation exigée retirée',
        subject: 'Cariste, CACES R489 catégorie 3',
        change: 'plus exigée par le poste',
        detail: '',
      },
    ]);
    expect(lines(added.items)).toEqual([
      [
        'Habilitation exigée ajoutée',
        'Réceptionnaire, CACES R489 catégorie 3 : exigée par le poste',
      ],
    ]);
  });

  it('compare l’exigence d’un poste présent des deux côtés, même à d’autres jours', () => {
    const before = demoGeneration(
      'avant',
      [{ day: 0, slot: 'morning', position: 'forkliftDriver', required: 1 }],
      [],
    );
    const after = withRequiredSkills(
      demoGeneration(
        'après',
        [{ day: 1, slot: 'morning', position: 'forkliftDriver', required: 1 }],
        [],
      ),
      'forkliftDriver',
      [],
    );

    expect(lines(compare(before, after).items)).toEqual([
      ['Besoin supprimé', 'Cariste · lundi 7 matin : 1 → 0'],
      ['Besoin ajouté', 'Cariste · mardi 8 matin : 0 → 1'],
      ['Habilitation exigée retirée', 'Cariste, CACES R489 catégorie 3 : plus exigée par le poste'],
    ]);
  });

  it('montre les horaires changés d’un créneau type, pour tous ses jours', () => {
    const inputs = changesTo(withLongerSlot(demoGeneration('après'), 'morning', 60));

    expect(inputs.items).toEqual([
      {
        nature: 'changed',
        title: 'Horaires modifiés',
        subject: 'Matin',
        change: '06 h–13 h 20 → 06 h–14 h 20',
        detail: 'pause de 20 min, 7 h → 8 h effectives',
      },
    ]);
  });

  it('compare les pauses : déplacée, inconnue dans une ancienne génération, ou absente', () => {
    const older = withoutBreaks(BEFORE);

    const moved = changesTo(withBreakMoved(demoGeneration('après'), 'morning', 60));
    const unknown = compare(older, demoGeneration('après'));
    const unknownWithLongerSlot = compare(
      older,
      withLongerSlot(demoGeneration('après'), 'morning', 60),
    );
    const added = compare(withoutPause(BEFORE, 'morning'), demoGeneration('après'));

    expect(moved.items).toEqual([
      {
        nature: 'changed',
        title: 'Horaires modifiés',
        subject: 'Matin',
        change: 'pause 09 h–09 h 20 → pause 10 h–10 h 20',
        detail: '',
      },
    ]);
    expect(unknown.items).toEqual([]);
    expect(unknownWithLongerSlot.items.map((item) => [item.change, item.detail])).toEqual([
      [
        '06 h–13 h 20 → 06 h–14 h 20',
        'pause non enregistrée dans le calcul d’avant, 7 h → 8 h effectives',
      ],
    ]);
    expect(added.items.map((item) => [item.change, item.detail])).toEqual([
      ['sans pause → pause 09 h–09 h 20', '7 h 20 → 7 h effectives'],
    ]);
  });

  it('compare les horaires d’un même jour et d’un même créneau type, quel que soit le poste', () => {
    const mondayMorning = { day: 0, slot: 'morning', required: 1 } as const;
    const before = demoGeneration('avant', [{ ...mondayMorning, position: 'forkliftDriver' }], []);
    const after = withLongerSlot(
      demoGeneration('après', [{ ...mondayMorning, position: 'orderPicker' }], []),
      'morning',
      60,
    );

    expect(lines(compare(before, after).items)).toEqual([
      ['Besoin supprimé', 'Cariste · lundi 7 matin : 1 → 0'],
      ['Besoin ajouté', 'Préparateur de commandes · lundi 7 matin : 0 → 1'],
      ['Horaires modifiés', 'Matin : 06 h–13 h 20 → 06 h–14 h 20'],
    ]);
  });

  it('nomme une règle retirée : « Heures prévues au contrat »', () => {
    const inputs = changesTo(withoutRule(demoGeneration('après'), 'VOLUME_CONTRACTUEL'));

    expect(lines(inputs.items)).toEqual([
      ['Règle retirée', 'Heures prévues au contrat : plus vérifiée'],
    ]);
  });

  it('ne masque aucune autre différence : contrat, habilitation, salarié écarté du calcul', () => {
    const contract = withContract(demoGeneration('après'), 'theo', {
      weeklyMinutesMin: 840,
      weeklyMinutesMax: 1440,
    });
    const licence = withLicenceExpiring(contract, 'ines', '2026-12-31');
    const excluded = withExcluded(licence, 'julien', 'ABSENCE_VALUATION_TO_DEFINE');

    const inputs = changesTo(excluded);

    expect(lines(inputs.items)).toEqual([
      ['Contrat modifié', 'Contrat de Théo Marchand : 14–21 h → 14–24 h'],
      [
        'Habilitation modifiée',
        'Inès Fabre, CACES R489 catégorie 3 : jusqu’au mer. 9 déc. → jusqu’au jeu. 31 déc.',
      ],
      ['Salarié écarté', 'Julien Faure : hors du calcul, durée d’absence à définir'],
    ]);
    expect(inputs.summary).toBe('3 données diffèrent');
  });

  it('compare le motif d’un salarié écarté des deux calculs, et celui qui arrive ou part écarté', () => {
    const withoutJulien = DEMO_PLAN.filter((assignment) => assignment.person !== 'julien');
    const withoutTheo = DEMO_PLAN.filter((assignment) => assignment.person !== 'theo');
    const toDefine = withExcluded(
      demoGeneration('avant', DEMO_NEEDS, withoutJulien),
      'julien',
      'ABSENCE_VALUATION_TO_DEFINE',
    );
    const noContract = withExcluded(
      demoGeneration('après', DEMO_NEEDS, withoutJulien),
      'julien',
      'NO_CONTRACT_COVERING_WEEK',
    );
    const theoAway = withoutEmployee(demoGeneration('avant', DEMO_NEEDS, withoutTheo), 'theo');
    const theoExcluded = withExcluded(
      demoGeneration('après', DEMO_NEEDS, withoutTheo),
      'theo',
      'NO_CONTRACT_COVERING_WEEK',
    );

    const reason = compare(toDefine, noContract).items;
    const arrives = compare(theoAway, theoExcluded).items;
    const leaves = compare(theoExcluded, theoAway).items;

    expect(lines(reason)).toEqual([
      [
        'Salarié toujours écarté',
        'Julien Faure : durée d’absence à définir → aucun contrat ne couvre la semaine',
      ],
    ]);
    expect(lines(arrives)).toEqual([
      ['Salarié écarté', 'Théo Marchand : hors du calcul, aucun contrat ne couvre la semaine'],
    ]);
    expect(lines(leaves)).toEqual([
      ['Salarié sorti', 'Théo Marchand : ne fait plus partie du site'],
    ]);
    expect([...reason, ...arrives, ...leaves].map((item) => item.nature)).toEqual([
      'changed',
      'added',
      'removed',
    ]);
  });
});
