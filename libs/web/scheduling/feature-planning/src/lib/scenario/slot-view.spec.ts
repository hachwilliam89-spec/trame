import type { SlotHours } from '@trame/web/scheduling/data-access';
import { DEMO_CATALOG, templateId } from '../comparison/demo-week.fixture';
import {
  effectiveLabel,
  hoursChangeLabel,
  hoursLabel,
  slotError,
  slotRefusalNotice,
} from './slot-view';

const morning: SlotHours = {
  startTime: '06:00',
  endTime: '13:20',
  breakStartTime: '10:00',
  breakMinutes: 20,
};
const night: SlotHours = {
  startTime: '22:00',
  endTime: '06:00',
  breakStartTime: '02:00',
  breakMinutes: 30,
};

describe('Horaires d’un créneau du scénario (US-094)', () => {
  it('accepte un créneau de jour, un créneau de nuit et une pause en fin de créneau', () => {
    expect(slotError(morning)).toBeUndefined();
    expect(slotError(night)).toBeUndefined();
    expect(slotError({ ...morning, breakStartTime: '13:00' })).toBeUndefined();
  });

  it.each([
    [{ breakStartTime: '05:00' }, 'La pause doit tomber pendant le créneau.'],
    [{ breakStartTime: '13:10' }, 'La pause doit tomber pendant le créneau.'],
    [{ endTime: '06:00' }, 'Le début et la fin doivent être différents.'],
    [{ endTime: '' }, 'Renseignez les quatre valeurs.'],
    [{ breakMinutes: Number.NaN }, 'Renseignez les quatre valeurs.'],
    [{ breakMinutes: 0 }, 'Renseignez les quatre valeurs.'],
  ])('BDD « Horaires incohérents » : %o', (changes, message) => {
    expect(slotError({ ...morning, ...changes })).toBe(message);
  });

  it('annonce le temps effectif, pause déduite', () => {
    expect(effectiveLabel({ ...morning, endTime: '14:20' })).toBe('8 h effectives');
    expect(effectiveLabel(night)).toBe('7 h 30 effectives');
    expect(effectiveLabel({ ...morning, endTime: '' })).toBe('');
  });

  it('BDD : ne nomme que ce qui change', () => {
    expect(hoursLabel(morning)).toBe('06:00–13:20, pause de 20 min à 10:00');
    expect(hoursChangeLabel(morning, { ...morning, endTime: '14:20' })).toBe(
      '06:00–13:20 → 06:00–14:20',
    );
    expect(hoursChangeLabel(morning, { ...morning, breakMinutes: 30 })).toBe(
      'pause 20 min à 10:00 → 30 min à 10:00',
    );
  });

  it('BDD : des horaires changés ailleurs peuvent être remis', () => {
    const change = { shiftTemplateId: templateId('morning'), hours: morning };

    expect(
      slotRefusalNotice({ reason: 'conflict', change }, DEMO_CATALOG.shiftTemplates),
    ).toMatchObject({
      title: 'Ces horaires ont changé entre-temps.',
      actionLabel: 'Remettre mes horaires',
    });
  });
});
