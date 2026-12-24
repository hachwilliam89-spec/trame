import { parseArgs } from 'node:util';
import { validateEnv } from '@trame/platform/config';
import { z } from 'zod';

const USAGE = 'Usage : node load-demo.js --organization <UUID de l’organisation> [--with-planning]';

/** Même règle que l'API pour l'adresse de la base (`config/env.schema.ts`). */
const loadDemoEnvSchema = z.object({
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
});

/** Appel mal formé : le message rappelle l'usage. */
export class LoadDemoUsageError extends Error {
  constructor(problem: string) {
    super(`${problem}\n${USAGE}`);
    this.name = 'LoadDemoUsageError';
  }
}

export interface LoadDemoCommand {
  organizationId: string;
  databaseUrl: string;
  /** Demande aussi au moteur le planning initial de la semaine chargée. */
  withPlanning: boolean;
}

/**
 * Lit l'appel de la commande opérateur. L'organisation est l'attribut `organization_id` du compte
 * Keycloak qui verra la démonstration.
 */
export function readLoadDemoCommand(
  args: readonly string[],
  env: Record<string, unknown>,
): LoadDemoCommand {
  const { organizationId, withPlanning } = readArguments(args);
  const { DATABASE_URL } = validateEnv(loadDemoEnvSchema, env);
  return { organizationId, databaseUrl: DATABASE_URL, withPlanning };
}

function readArguments(
  args: readonly string[],
): Pick<LoadDemoCommand, 'organizationId' | 'withPlanning'> {
  let values: { organization?: string; 'with-planning'?: boolean };
  try {
    values = parseArgs({
      args: [...args],
      options: { organization: { type: 'string' }, 'with-planning': { type: 'boolean' } },
      strict: true,
      allowPositionals: false,
    }).values;
  } catch {
    throw new LoadDemoUsageError('Appel non reconnu.');
  }
  const organizationId = z.uuid().safeParse(values.organization);
  if (!organizationId.success) {
    throw new LoadDemoUsageError('L’organisation doit être un UUID.');
  }
  return {
    organizationId: organizationId.data,
    withPlanning: values['with-planning'] ?? false,
  };
}
