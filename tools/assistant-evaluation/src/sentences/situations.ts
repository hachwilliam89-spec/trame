import type { CoverageGap, Situation, TightenedRule } from './sentence-case';

const HOUR = 60;

const saturdayGap: CoverageGap = {
  id: 'saturday-morning-forklift',
  day: 'samedi',
  slotId: 'morning',
  position: 'Cariste',
  missingCount: 1,
};

const tuesdayGap: CoverageGap = {
  id: 'tuesday-afternoon-picker',
  day: 'mardi',
  slotId: 'afternoon',
  position: 'Préparateur de commandes',
  missingCount: 2,
};

/** Limites légales : `docs/cadrage.md`, §6. */
const strictDailyRest: TightenedRule = {
  id: 'REPOS_QUOTIDIEN_MIN',
  label: 'Repos quotidien',
  currentMinutes: 12 * HOUR,
  legalLimitMinutes: 11 * HOUR,
};

const strictDailyDuration: TightenedRule = {
  id: 'DUREE_QUOTIDIENNE_MAX',
  label: 'Durée quotidienne maximale',
  currentMinutes: 8 * HOUR,
  legalLimitMinutes: 10 * HOUR,
};

const strictWeeklyDuration: TightenedRule = {
  id: 'DUREE_HEBDOMADAIRE_MAX',
  label: 'Durée hebdomadaire maximale',
  currentMinutes: 32 * HOUR,
  legalLimitMinutes: 48 * HOUR,
};

function situation(gaps: CoverageGap[], tightenedRules: TightenedRule[]): Situation {
  return {
    gaps,
    slots: [
      { id: 'morning', label: 'Matin' },
      { id: 'afternoon', label: 'Après-midi' },
    ],
    tightenedRules,
    employees: [
      { code: 'S01', firstName: 'Fatou', lastName: 'Diallo' },
      { code: 'S02', firstName: 'Yanis', lastName: 'Morel' },
      { code: 'S03', firstName: 'Inès', lastName: 'Fabre' },
    ],
  };
}

export const saturdayMorningGap = situation([saturdayGap], []);
export const tuesdayAfternoonGap = situation([tuesdayGap], []);
export const twoGaps = situation([saturdayGap, tuesdayGap], []);
export const strictRest = situation([saturdayGap], [strictDailyRest]);
export const strictDay = situation([tuesdayGap], [strictDailyDuration]);
export const strictWeek = situation([saturdayGap, tuesdayGap], [strictWeeklyDuration]);
export const allRulesStrict = situation(
  [saturdayGap, tuesdayGap],
  [strictDailyRest, strictDailyDuration, strictWeeklyDuration],
);
