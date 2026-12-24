import type { ScheduleGenerationV1 } from '@trame/shared/contracts/scheduling';
import type { AbsenceV1 } from '@trame/shared/contracts/staff';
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
function schedule(options: { unavailabilities?: object[]; excluded?: string[] } = {}) {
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
      employees: [{ id: YANIS, unavailabilities: options.unavailabilities ?? [] }],
    },
  } as unknown as ScheduleGenerationV1;
}

function changes(planning: ScheduleGenerationV1, absences: AbsenceV1[]): string[] {
  return absenceModifications(planning, absences).map(({ change }) => change);
}

describe('Absences modifiées depuis le planning affiché (US-094)', () => {
  it('BDD : une absence déclarée depuis le calcul est une modification', () => {
    expect(absenceModifications(schedule(), [absence(YANIS)])).toMatchObject([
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

  describe('salarié écarté faute de durée d’absence', () => {
    const planning = schedule({ excluded: [CAMILLE] });
    const known = absence(CAMILLE, MONDAY, '2026-12-10T12:00:00.000Z');

    it('son absence déjà connue du calcul ne compte pas', () => {
      expect(changes(planning, [known])).toEqual([]);
    });

    it('son absence supprimée le fait revenir dans le calcul', () => {
      expect(changes(planning, [])).toEqual(['returned']);
    });

    it('une absence remplacée compte aussi', () => {
      expect(changes(planning, [absence(CAMILLE)])).toEqual(['declared', 'returned']);
    });
  });
});
