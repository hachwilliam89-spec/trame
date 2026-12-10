import * as rulesApplication from '@trame/api/rules/application';
import * as rulesDomain from '@trame/api/rules/domain';
import { DomainError } from '@trame/api/rules/domain';
import type { ErrorClass } from '@trame/platform/problem-details';
import { rulesErrorMappings } from './rules-error-mappings';

function isErrorClass(value: unknown): value is ErrorClass {
  return typeof value === 'function' && value.prototype instanceof Error;
}

function errorClassesOf(moduleExports: Record<string, unknown>): ErrorClass[] {
  return Object.values(moduleExports).filter(isErrorClass);
}

describe('rulesErrorMappings', () => {
  it("traduit chaque erreur du domaine et de l'application : aucune ne finit en 500", () => {
    const mappedErrors = rulesErrorMappings.map((mapping) => mapping.error);
    const errorClasses = [
      ...errorClassesOf(rulesDomain),
      ...errorClassesOf(rulesApplication),
    ].filter((errorClass) => errorClass !== DomainError);

    expect(errorClasses.length).toBeGreaterThan(0);
    for (const errorClass of errorClasses) {
      expect(mappedErrors, errorClass.name).toContain(errorClass);
    }
  });
});
