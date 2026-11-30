import { hoursBand } from './hours-band';

const FORTY_EIGHT_HOURS = 48 * 60;

describe('bande d’heures face au contrat', () => {
  it('BDD : place la bande du minimum restant au maximum du contrat, et le repère aux heures planifiées', () => {
    const camille = {
      weeklyMinutesMin: 28 * 60,
      weeklyMinutesMax: 35 * 60,
      absenceMinutes: 7 * 60,
    };

    expect(hoursBand(camille, 28 * 60, FORTY_EIGHT_HOURS)).toEqual({
      startPercent: 43.75,
      widthPercent: 29.17,
      markerPercent: 58.33,
      scaleLabel: 'Échelle de 0 à 48 h',
    });
  });

  it('arrondit la largeur après la soustraction, et non à partir de bornes déjà arrondies', () => {
    const contract = { weeklyMinutesMin: 28 * 60, weeklyMinutesMax: 35 * 60 };

    expect(hoursBand(contract, 7 * 60, FORTY_EIGHT_HOURS)).toMatchObject({
      startPercent: 58.33,
      widthPercent: 14.58,
      markerPercent: 14.58,
    });
  });

  it('garde le repère sur l’échelle quand les heures la dépassent', () => {
    const contract = { weeklyMinutesMin: 0, weeklyMinutesMax: 60 * 60 };

    expect(hoursBand(contract, 52 * 60, FORTY_EIGHT_HOURS)).toMatchObject({
      startPercent: 0,
      widthPercent: 100,
      markerPercent: 100,
    });
  });
});
