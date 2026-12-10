import { DomainError } from '../domain-error';
import type { AdjustableRule } from './adjustable-rules';

/** Valeur hors des bornes de sa règle : le message donne les bornes et la limite légale. */
export class RuleValueOutOfBoundsError extends DomainError {
  constructor(rule: AdjustableRule) {
    const legalLimit = rule.legalLimitKind === 'MINIMUM' ? 'Minimum légal' : 'Maximum légal';
    super(
      `${rule.label} : entre ${hours(rule.minimumMinutes)} et ${hours(rule.maximumMinutes)}. ` +
        `${legalLimit} : ${hours(rule.legalLimitMinutes)} (${rule.legalReference}).`,
    );
  }
}

/** `660` → `11 h`, `450` → `7 h 30`. */
function hours(minutes: number): string {
  const wholeHours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  if (remainder === 0) {
    return `${wholeHours} h`;
  }
  return `${wholeHours} h ${remainder.toString().padStart(2, '0')}`;
}
