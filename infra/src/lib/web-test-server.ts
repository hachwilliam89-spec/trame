import {
  createServer,
  request as proxyRequest,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http';
import { createServer as createSecureServer } from 'node:https';
import { readFile } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';

import type { TestCertificate } from './test-certificate';

/** Les routes de l'application, servies par `index.html` comme le fait nginx (`try_files`). */
const APPLICATION_ROUTES = [
  '/',
  '/oidc-callback',
  '/planning',
  '/planning/comparaison',
  '/diagnostic',
  '/mentions-legales',
];

/** La demande d'un assistant porte son identifiant dans l'adresse. */
const AUTHORIZATION_ROUTE = /^\/autoriser\/[\w-]+$/;

const CONTENT_SECURITY_POLICY_FILE = resolve(
  __dirname,
  '../../docker/web/content-security-policy.txt',
);

/** Sert le vrai build Angular et son proxy, sur une origine isolée de chaque test. */
export async function startWebServer(options: {
  port: number;
  apiOrigin: string;
  issuerOrigin: string;
  /** Ouvre la démonstration, en HTTPS : WebKit refuse un cookie `Secure` reçu en HTTP. */
  demoCertificate?: TestCertificate;
}) {
  const root = resolve(__dirname, '../../../dist/apps/web/browser');
  const handle = (request: IncomingMessage, response: ServerResponse) => {
    if (request.url?.startsWith('/api/')) {
      proxy(request, response, options.apiOrigin);
      return;
    }
    void serveAsset(root, request, response, options).catch(() => {
      response.writeHead(500);
      response.end();
    });
  };
  const certificate = options.demoCertificate;
  const server = certificate ? createSecureServer(certificate, handle) : createServer(handle);
  await new Promise<void>((done) => server.listen(options.port, '127.0.0.1', done));
  return {
    origin: `${certificate ? 'https' : 'http'}://127.0.0.1:${options.port}`,
    stop: () =>
      new Promise<void>((done, reject) => {
        server.closeAllConnections();
        server.close((error) => (error ? reject(error) : done()));
      }),
  };
}
function proxy(request: IncomingMessage, response: ServerResponse, origin: string): void {
  const destination = new URL(origin);
  const headers = { ...request.headers, host: destination.host };
  const outgoing = proxyRequest(
    {
      protocol: destination.protocol,
      hostname: destination.hostname,
      port: destination.port,
      path: request.url,
      method: request.method,
      headers,
    },
    (incoming) => {
      response.writeHead(incoming.statusCode ?? 502, incoming.headers);
      incoming.pipe(response);
    },
  );
  outgoing.on('error', () => {
    if (!response.headersSent) response.writeHead(502);
    response.end();
  });
  response.on('close', () => outgoing.destroy());
  request.pipe(outgoing);
}
async function serveAsset(
  root: string,
  request: IncomingMessage,
  response: ServerResponse,
  options: { issuerOrigin: string; demoCertificate?: TestCertificate },
): Promise<void> {
  const path = new URL(request.url ?? '/', 'http://localhost').pathname;
  response.setHeader('Cache-Control', 'no-store');
  if (path === '/config.json') {
    response.setHeader('content-type', 'application/json');
    response.end(
      JSON.stringify({
        apiBasePath: '/api/v1',
        authServerUrl: options.issuerOrigin,
        realm: 'trame',
        clientId: 'trame-dev',
        isDemoOpen: options.demoCertificate !== undefined,
      }),
    );
    return;
  }
  response.setHeader('Content-Security-Policy', await contentSecurityPolicy(options.issuerOrigin));
  const isApplicationRoute = APPLICATION_ROUTES.includes(path) || AUTHORIZATION_ROUTE.test(path);
  const relative = isApplicationRoute ? '/index.html' : decodeURIComponent(path);
  const file = resolve(root, '.' + relative);
  if (!file.startsWith(root + sep)) {
    response.writeHead(404);
    response.end();
    return;
  }
  const types: Record<string, string> = {
    '.html': 'text/html',
    '.js': 'text/javascript',
    '.css': 'text/css',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon',
  };
  try {
    const data = await readFile(file);
    response.setHeader('Content-Type', types[extname(file)] ?? 'application/octet-stream');
    response.end(data);
  } catch {
    response.writeHead(404);
    response.end();
  }
}

/** La CSP de production : les parcours dans les navigateurs échouent si elle bloque l'application. */
async function contentSecurityPolicy(issuerOrigin: string): Promise<string> {
  const policy = await readFile(CONTENT_SECURITY_POLICY_FILE, 'utf8');
  return policy.replaceAll('AUTH_ORIGIN', issuerOrigin).replaceAll('\n', ' ').trim();
}
