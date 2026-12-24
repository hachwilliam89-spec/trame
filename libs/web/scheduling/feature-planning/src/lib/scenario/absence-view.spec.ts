import type { AbsenceV1 } from '@trame/shared/contracts/staff';
import { DEMO_CATALOG, demoGeneration, personId } from '../comparison/demo-week.fixture';
import {
  absenceFormError,
  absencePeriodOf,
  absenceRefusalNotice,
  absenceRows,
  emptyAbsenceForm,
  periodLabel,
  type AbsenceForm,
} from './absence-view';

const MONDAY = '2026-12-07';
const PARIS = 'Europe/Paris';
const monday = { startsAt: '2026-12-06T23:00:00Z', endsAt: '2026-12-07T23:00:00Z' };
const yanisMonday = { employeeId: personId('yanis'), ...monday };
const absence = { id: 'absence-1', ...yanisMonday, reason: 'LEAVE' } as AbsenceV1;

function form(changes: Partial<AbsenceForm> = {}): AbsenceForm {
  const empty = emptyAbsenceForm(DEMO_CATALOG, MONDAY);
  return { ...empty, employeeId: personId('yanis'), ...changes };
}

describe('Absences du scénario (US-094)', () => {
  it('BDD : une journée entière va de minuit à minuit le lendemain, à l’heure du site', () => {
    expect(absencePeriodOf(form(), PARIS)).toEqual(yanisMonday);
  });

  it('une journée de changement d’heure garde ses minuits : 25 heures le 25 octobre', () => {
    const october = form({ firstDay: '2026-10-25', lastDay: '2026-10-25' });

    expect(absencePeriodOf(october, PARIS)).toMatchObject({
      startsAt: '2026-10-24T22:00:00Z',
      endsAt: '2026-10-25T23:00:00Z',
    });
  });

  it('sans journées entières, l’heure de début vaut le premier jour et l’heure de fin le dernier', () => {
    const partial = form({ lastDay: '2026-12-09', wholeDays: false });

    expect(absencePeriodOf(partial, PARIS)).toMatchObject({
      startsAt: '2026-12-07T05:00:00Z',
      endsAt: '2026-12-09T09:00:00Z',
    });
  });

  it.each([
    [{ firstDay: '2026-12-09' }, 'La fin doit suivre le début.'],
    [{ wholeDays: false, endTime: '06:00' }, 'La fin doit suivre le début.'],
    [{ wholeDays: false, endTime: '' }, 'Renseignez les deux heures.'],
  ])('refuse une saisie incomplète ou inversée (%o)', (changes, message) => {
    expect(absenceFormError(form(changes), [], PARIS)).toBe(message);
  });

  it('refuse de déclarer deux fois la même absence', () => {
    expect(absenceFormError(form(), [absence], PARIS)).toBe('Cette absence est déjà déclarée.');
    expect(absenceFormError(form({ lastDay: '2026-12-08' }), [absence], PARIS)).toBeUndefined();
  });

  it.each([
    [monday, 'le lun. 7 (journée)'],
    [{ ...monday, endsAt: '2026-12-09T23:00:00Z' }, 'du lun. 7 au mer. 9 (journées entières)'],
    [
      { startsAt: '2026-12-07T05:00:00Z', endsAt: '2026-12-07T09:00:00Z' },
      'le lun. 7, de 06:00 à 10:00',
    ],
    [
      { startsAt: '2026-12-07T05:00:00Z', endsAt: '2026-12-09T09:00:00Z' },
      'du lun. 7 à 06:00 au mer. 9 à 10:00',
    ],
    [
      { startsAt: '2026-12-12T23:00:00Z', endsAt: '2026-12-14T23:00:00Z' },
      'du dim. 13 au lun. 14 déc. (journées entières)',
    ],
  ])('nomme une période (%o)', (period, label) => {
    expect(periodLabel(period, PARIS, MONDAY)).toBe(label);
  });

  it('BDD : liste l’absence avec son motif, et dit quand elle ne touche aucun créneau', () => {
    const sunday = {
      ...absence,
      startsAt: '2026-12-12T23:00:00Z',
      endsAt: '2026-12-13T23:00:00Z',
    };

    const rows = absenceRows([sunday, absence], DEMO_CATALOG, MONDAY, demoGeneration('A'));

    expect(rows.map(({ name, detail, note }) => [name, detail, note])).toEqual([
      ['Yanis Morel', 'Le lun. 7 (journée) · Congé', ''],
      [
        'Yanis Morel',
        'Le dim. 13 (journée) · Congé',
        'Ne touche aucun créneau du planning affiché.',
      ],
    ]);
  });

  it('BDD : dit qu’une absence non enregistrée ne compte pas', () => {
    const change = { kind: 'declare', period: yanisMonday, reason: 'LEAVE' } as const;

    expect(absenceRefusalNotice({ reason: 'failed', change }, DEMO_CATALOG, MONDAY)).toEqual({
      title: 'L’absence n’est pas enregistrée.',
      text: 'Elle ne compte pas dans le prochain calcul (Yanis Morel, le lun. 7 (journée)).',
      actionLabel: 'Réessayer',
    });
  });
});
