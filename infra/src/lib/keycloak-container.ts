import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { parseEnv, promisify } from 'node:util';
import { ENV_EXAMPLE_PATH } from './compose';
import { reserveFreePort } from './dev-stack';
import { devStackImage } from './pinned-images';

const run = promisify(execFile);

export interface KeycloakContainer {
  baseUrl: string;
  /** Administration du serveur : compte initial du conteneur jetable, propre au test. */
  adminToken(): Promise<string>;
  stop(): Promise<void>;
}

interface DevClient {
  id: string;
  redirectUris: string[];
  webOrigins: string[];
}

/**
 * Keycloak jetable qui importe un realm généré. Le compte d'administration initial n'existe que
 * dans ce conteneur, détruit à la fin du test.
 */
export async function startKeycloakWithRealm(realmFile: string): Promise<KeycloakContainer> {
  const port = await reserveFreePort();
  const adminPassword = 'test-only-' + process.pid;
  const name = 'trame-realm-test-' + process.pid;
  await run('docker', [
    'run',
    '--detach',
    '--name',
    name,
    '--publish',
    `127.0.0.1:${port}:8080`,
    '--env',
    'KC_BOOTSTRAP_ADMIN_USERNAME=test-admin',
    '--env',
    `KC_BOOTSTRAP_ADMIN_PASSWORD=${adminPassword}`,
    '--volume',
    `${realmFile}:/opt/keycloak/data/import/realm.json:ro`,
    devStackImage('keycloak'),
    'start-dev',
    '--import-realm',
  ]);
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    await waitUntilReady(baseUrl);
  } catch (error) {
    // Sans les journaux, un import de realm refusé ne se distingue pas d'un démarrage lent.
    const diagnostics = await containerDiagnostics(name);
    await run('docker', ['rm', '--force', name]).catch(() => undefined);
    throw new Error(`${String(error)}\n${diagnostics}`);
  }
  return {
    baseUrl,
    adminToken: () => masterAdminToken(baseUrl, 'test-admin', adminPassword),
    stop: async () => {
      await run('docker', ['rm', '--force', name]);
    },
  };
}

async function containerDiagnostics(name: string): Promise<string> {
  const sections: string[] = [];
  for (const args of [
    ['ps', '--all', '--filter', `name=${name}`, '--format', '{{.Names}} {{.Status}}'],
    ['logs', '--tail', '80', name],
  ]) {
    try {
      const { stdout, stderr } = await run('docker', args);
      sections.push(`docker ${args[0]} :\n${stdout}${stderr}`);
    } catch (error) {
      sections.push(`docker ${args[0]} a échoué : ${String(error)}`);
    }
  }
  return sections.join('\n');
}

async function waitUntilReady(baseUrl: string): Promise<void> {
  for (let attempt = 0; attempt < 120; attempt++) {
    try {
      const response = await fetch(`${baseUrl}/realms/master`, {
        signal: AbortSignal.timeout(2000),
      });
      if (response.ok) return;
    } catch {
      // Keycloak démarre : on réessaie.
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error('Keycloak n’a pas démarré en 120 s.');
}

/**
 * Ajoute une origine à celles du client de développement. Le realm n'en déclare qu'une, alors que
 * le test sert deux sites : l'un sans démonstration, l'autre avec.
 */
export async function allowDevClientOrigin(baseUrl: string, origin: string): Promise<void> {
  const environment = parseEnv(await readFile(ENV_EXAMPLE_PATH, 'utf8'));
  const token = await masterAdminToken(
    baseUrl,
    environment['KEYCLOAK_ADMIN_USER'] ?? '',
    environment['KEYCLOAK_ADMIN_PASSWORD'] ?? '',
  );
  const headers = { authorization: 'Bearer ' + token, 'content-type': 'application/json' };
  const clientsUrl = `${baseUrl}/admin/realms/trame/clients`;
  const found = await fetch(`${clientsUrl}?clientId=trame-dev`, { headers });
  const [client] = (await found.json()) as DevClient[];
  if (client === undefined) throw new Error('Client trame-dev introuvable');
  const updated = await fetch(`${clientsUrl}/${client.id}`, {
    method: 'PUT',
    headers,
    body: JSON.stringify({
      ...client,
      redirectUris: [...client.redirectUris, `${origin}/oidc-callback`],
      webOrigins: [...client.webOrigins, origin],
    }),
  });
  if (!updated.ok) throw new Error('Origine refusée par Keycloak : HTTP ' + updated.status);
}

async function masterAdminToken(
  baseUrl: string,
  username: string,
  password: string,
): Promise<string> {
  const response = await fetch(`${baseUrl}/realms/master/protocol/openid-connect/token`, {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'password',
      client_id: 'admin-cli',
      username,
      password,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error('Jeton d’administration refusé : HTTP ' + response.status);
  const body = (await response.json()) as { access_token: string };
  return body.access_token;
}
