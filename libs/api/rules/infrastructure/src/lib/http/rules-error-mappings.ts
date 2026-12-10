import { RuleParametersChangedError, SiteNotFoundError } from '@trame/api/rules/application';
import { RuleValueOutOfBoundsError } from '@trame/api/rules/domain';
import type { ErrorMapping } from '@trame/platform/problem-details';

/**
 * Réponse HTTP de chaque erreur du contexte. Un test vérifie que toute erreur du domaine et de
 * l'application figure ici : une erreur oubliée deviendrait un 500.
 */
export const rulesErrorMappings: ErrorMapping[] = [
  { error: SiteNotFoundError, status: 404 },
  { error: RuleParametersChangedError, status: 409 },
  // Erreur de champ : rendue comme une erreur de validation du contrat (400 avec `errors`).
  { error: RuleValueOutOfBoundsError, pointer: '#/values', code: 'rule_value_out_of_bounds' },
];
