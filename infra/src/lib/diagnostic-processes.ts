import { spawn, type ChildProcess } from 'node:child_process';
import { resolve } from 'node:path';
import { isolatedEnvironment } from './compose';
import { waitUntilResponding } from './dev-stack';
export async function startDiagnosticProcesses(options: { databaseUrl: string; amqpUrl: string }) {
  const root = resolve(__dirname, '../../..');
  const env = await isolatedEnvironment({
    DATABASE_URL: options.databaseUrl,
    AMQP_URL: options.amqpUrl,
    DIAGNOSTIC_TOPOLOGY_FILE: resolve(root, 'infra/rabbitmq/diagnostic-topology.json'),
  });
  const transport = spawn(
    resolve(root, 'node_modules/.bin/tsx'),
    ['--tsconfig', 'tsconfig.base.json', 'apps/relay/src/main.ts'],
    { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] },
  );
  const worker = spawn('uv', ['run', '--frozen', 'python', '-m', 'trame_engine.worker'], {
    cwd: resolve(root, 'apps/engine'),
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let logs = '';
  for (const child of [transport, worker]) {
    child.stdout.on('data', (chunk: Buffer) => {
      logs += chunk.toString();
    });
    child.stderr.on('data', (chunk: Buffer) => {
      logs += chunk.toString();
    });
  }
  return {
    logs: () => logs,
    stop: () => Promise.all([stopProcess(transport), stopProcess(worker)]),
  };
}

/** L'API HTTP du moteur, à laquelle l'API confie chaque ajustement à la main (US-070). */
export async function startEngineApi(port: number) {
  const child = spawn('uv', ['run', '--frozen', 'python', '-m', 'trame_engine'], {
    cwd: resolve(__dirname, '../../../apps/engine'),
    env: await isolatedEnvironment({ ENGINE_HOST: '127.0.0.1', ENGINE_PORT: String(port) }),
    stdio: 'ignore',
  });
  await waitUntilResponding(`http://127.0.0.1:${port}/health`);
  return { stop: () => stopProcess(child) };
}

async function stopProcess(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) return;
  await new Promise<void>((resolve) => {
    const timeout = setTimeout(() => child.kill('SIGKILL'), 5000);
    child.once('close', () => {
      clearTimeout(timeout);
      resolve();
    });
    child.kill('SIGTERM');
  });
}
