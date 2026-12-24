import type { ScheduleGenerationV1 } from '@trame/shared/contracts/scheduling';
import type { AbsenceV1, EmployeeAbsenceValuationV1 } from '@trame/shared/contracts/staff';
import { absenceModifications } from './absence-modifications';

const YANIS = '0190f0a0-0000-7000-8000-000000000042';
const CAMILLE = '0190f0a0-0000-7000-8000-000000000041';
const MONDAY = { startsAt: '2026-12-06T23:00:00.000Z', endsAt: '2026-12-07T23:00:00.000Z' };
/** Le même lundi, écrit par l'instantané avec le décalage du site. */
const SNAPSHOT_MONDAY = {
  startsAt: '2026-12-07T00:00:00+01:00',
  endsAt: '2026-12-08T00:00:00+01:00',
};

function absence(employeeId: string, period = MONDAY, createdAt = '2026-12-10T14:00:00.000Z') {
  return { id: 'absence-1', employeeId, ...period, reason: 'LEAVE', createdAt } as AbsenceV1;
}

/** Un planning avec un seul créneau, le lundi matin, calculé le 10 décembre à 14 h. */
function schedule(
  options: { unavailabilities?: object[]; excluded?: string[]; absenceMinutes?: number } = {},
) {
  return {
    createdAt: '2026-12-10T13:00:00.000Z',
    excludedEmployees: (options.excluded ?? []).map((employeeId) => ({
      employeeId,
      reason: 'ABSENCE_VALUATION_TO_DEFINE',
    })),
    problem: {
      weekStartsOn: '2026-12-07',
      timeZone: 'Europe/Paris',
      shifts: [{ startsAt: '2026-12-07T06:00:00+01:00', endsAt: '2026-12-07T13:20:00+01:00' }],
      employees: [
        {
          id: YANIS,
          unavailabilities: options.unavailabilities ?? [],
          contract: { absenceMinutes: options.absenceMinutes ?? 0 },
        },
      ],
    },
  } as unknown as ScheduleGenerationV1;
}

/** La valorisation d'un salarié ; `null` tant qu'elle reste à définir. */
function valued(absenceMinutes: number | null, employeeId = YANIS) {
  const status = absenceMinutes === null ? 'TO_DEFINE' : 'VALUED';
  return { employeeId, status, absenceMinutes } as EmployeeAbsenceValuationV1;
}

function changes(
  planning: ScheduleGenerationV1,
  absences: AbsenceV1[],
  valuations: EmployeeAbsenceValuationV1[] = [],
): string[] {
  return absenceModifications(planning, { absences, valuations }).map(({ change }) => change);
}

describe('Absences modifiées depuis le planning affiché (US-094)', () => {
  it('BDD : une absence déclarée depuis le calcul est une modification', () => {
    expect(
      absenceModifications(schedule(), { absences: [absence(YANIS)], valuations: [] }),
    ).toMatchObject([
      { kind: 'absence', change: 'declared', period: { employeeId: YANIS, ...MONDAY } },
    ]);
  });

  it('reconnaît une absence déjà lue par le calcul, malgré l’écriture du décalage', () => {
    expect(changes(schedule({ unavailabilities: [SNAPSHOT_MONDAY] }), [absence(YANIS)])).toEqual(
      [],
    );
  });

  it('compte une absence supprimée depuis le calcul', () => {
    expect(changes(schedule({ unavailabilities: [SNAPSHOT_MONDAY] }), [])).toEqual(['deleted']);
  });

  it('ne compte pas une absence qui ne touche aucun créneau : le moteur ne la lit pas', () => {
    const sunday = { startsAt: '2026-12-12T23:00:00.000Z', endsAt: '2026-12-13T23:00:00.000Z' };

    expect(changes(schedule(), [absence(YANIS, sunday)])).toEqual([]);
  });

  it('ne prend pas pour supprimée une absence de la semaine suivante, que l’API ne liste pas ici', () => {
    const nextMonday = {
      startsAt: '2026-12-14T00:00:00+01:00',
      endsAt: '2026-12-15T00:00:00+01:00',
    };

    expect(changes(schedule({ unavailabilities: [nextMonday] }), [])).toEqual([]);
  });

  it('ne compte pas l’absence d’un salarié que le calcul ne peut pas prendre', () => {
    expect(changes(schedule(), [absence(CAMILLE)])).toEqual([]);
  });

  describe('absence sans créneau, mais valorisée par une référence figée', () => {
    const sunday = { startsAt: '2026-12-12T23:00:00.000Z', endsAt: '2026-12-13T23:00:00.000Z' };
    const before = '2026-12-10T12:00:00.000Z';

    it('compte quand elle change le minimum contractuel', () => {
      expect(changes(schedule(), [absence(YANIS, sunday)], [valued(420)])).toEqual(['declared']);
    });

    it('compte aussi quand sa durée reste à définir : le salarié sortirait du calcul', () => {
      expect(changes(schedule(), [absence(YANIS, sunday)], [valued(null)])).toEqual(['declared']);
    });

    it('ne compte pas quand elle vaut zéro minute, ni quand le calcul l’a déjà retranchée', () => {
      const known = absence(YANIS, sunday, before);

      expect(changes(schedule(), [absence(YANIS, sunday)], [valued(0)])).toEqual([]);
      expect(changes(schedule({ absenceMinutes: 420 }), [known], [valued(420)])).toEqual([]);
    });

    it('sa suppression change aussi le minimum', () => {
      const modifications = absenceModifications(schedule({ absenceMinutes: 420 }), {
        absences: [],
        valuations: [],
      });

      expect(modifications).toEqual([
        {
          kind: 'absence',
          change: 'revalued',
          key: `absence/${YANIS}/revalued`,
          employeeId: YANIS,
          before: 420,
          after: 0,
        },
      ]);
    });

    it('un salarié écarté pour une absence sans créneau n’est pas dit de retour', () => {
      const excluded = schedule({ excluded: [CAMILLE] });

      const toDefine = [valued(null, CAMILLE)];

      expect(changes(excluded, [absence(CAMILLE, sunday, before)], toDefine)).toEqual([]);
    });
  });

  describe('salarié écarté faute de durée d’absence', () => {
    const planning = schedule({ excluded: [CAMILLE] });
    const known = absence(CAMILLE, MONDAY, '2026-12-10T12:00:00.000Z');

    it('son absence déjà connue du calcul ne compte pas', () => {
      expect(changes(planning, [known], [valued(null, CAMILLE)])).toEqual([]);
    });

    it('son absence supprimée le fait revenir dans le calcul', () => {
      expect(changes(planning, [])).toEqual(['returned']);
    });

    it('une absence remplacée compte aussi', () => {
      const valuations = [valued(420, CAMILLE)];

      expect(changes(planning, [absence(CAMILLE)], valuations)).toEqual(['declared', 'returned']);
    });

    it('revient dans le calcul quand l’absence à définir est supprimée, même s’il en garde une autre', () => {
      expect(changes(planning, [known], [valued(420, CAMILLE)])).toEqual(['returned']);
    });

    it('reste écarté tant que la durée d’une absence reste à définir', () => {
      const toDefine = [valued(null, CAMILLE)];

      expect(changes(planning, [absence(CAMILLE)], toDefine)).toEqual(['declared']);
    });
  });
});
