import type { ShiftTemplateV1 } from '@trame/shared/contracts/organization';
import type { SchedulingProblemV1 } from '@trame/shared/contracts/scheduling';
import { slotModifications } from './slot-modifications';

const MORNING = '0190f0a0-0000-7000-8000-000000000011';
const NIGHT = '0190f0a0-0000-7000-8000-000000000013';
const MORNING_BREAK = {
  startsAt: '2026-12-07T10:00:00+01:00',
  endsAt: '2026-12-07T10:20:00+01:00',
};

function template(id: string, startTime: string, endTime: string, breakStart: string) {
  const shiftBreak = { startTime: breakStart, durationMinutes: 20 };
  return { id, startTime, endTime, break: shiftBreak } as ShiftTemplateV1;
}

function problemWith(shifts: object[]) {
  return { timeZone: 'Europe/Paris', shifts } as unknown as SchedulingProblemV1;
}

const problem = problemWith([
  {
    shiftTemplateId: MORNING,
    startsAt: '2026-12-07T06:00:00+01:00',
    endsAt: '2026-12-07T13:20:00+01:00',
    breaks: [MORNING_BREAK],
  },
]);

describe('Horaires modifiés depuis le planning affiché (US-094)', () => {
  it('ne trouve rien quand les horaires sont ceux du calcul', () => {
    expect(slotModifications(problem, [template(MORNING, '06:00', '13:20', '10:00')])).toEqual([]);
  });

  it('BDD : la fin du matin passée de 13:20 à 14:20 est une seule modification', () => {
    const before = {
      startTime: '06:00',
      endTime: '13:20',
      breakStartTime: '10:00',
      breakMinutes: 20,
    };

    expect(slotModifications(problem, [template(MORNING, '06:00', '14:20', '10:00')])).toEqual([
      { kind: 'slot', key: MORNING, before, after: { ...before, endTime: '14:20' } },
    ]);
  });

  it('compte une pause déplacée', () => {
    const [modification] = slotModifications(problem, [
      template(MORNING, '06:00', '13:20', '09:30'),
    ]);

    expect(modification?.before.breakStartTime).toBe('10:00');
    expect(modification?.after.breakStartTime).toBe('09:30');
  });

  it('suppose la pause inchangée quand un calcul ancien ne la garde pas', () => {
    const old = problemWith([{ ...problem.shifts[0], breaks: undefined }]);

    expect(slotModifications(old, [template(MORNING, '06:00', '13:20', '09:30')])).toEqual([]);
  });

  it('une nuit de changement d’heure ne fait pas croire à une modification', () => {
    // Le 28 mars 2027, 02:30 n'existe pas : la pause de cette nuit-là commence à 03:00.
    const spring = problemWith([
      {
        shiftTemplateId: NIGHT,
        startsAt: '2027-03-26T22:00:00+01:00',
        endsAt: '2027-03-27T06:00:00+01:00',
        breaks: [{ startsAt: '2027-03-27T02:30:00+01:00', endsAt: '2027-03-27T02:50:00+01:00' }],
      },
      {
        shiftTemplateId: NIGHT,
        startsAt: '2027-03-27T22:00:00+01:00',
        endsAt: '2027-03-28T06:00:00+02:00',
        breaks: [{ startsAt: '2027-03-28T03:00:00+02:00', endsAt: '2027-03-28T03:20:00+02:00' }],
      },
    ]);

    expect(slotModifications(spring, [template(NIGHT, '22:00', '06:00', '02:30')])).toEqual([]);
  });

  it('ignore un créneau que le calcul n’utilisait pas', () => {
    expect(slotModifications(problem, [template(NIGHT, '22:00', '06:00', '02:00')])).toEqual([]);
  });
});
