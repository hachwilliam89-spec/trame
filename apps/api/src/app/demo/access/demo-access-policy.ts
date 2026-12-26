import type { RequestAuthorizer } from '@trame/platform/auth';
import type { Request } from 'express';
import { ASSISTANT_ROLE } from '../assistant/assistant-actor-resolver';
import { DEMO_VISITOR_ROLE } from './demo-actor-resolver';

/**
 * Les seules routes ouvertes à un visiteur : ce que l'écran Planning et son panneau appellent.
 * Toute autre route, y compris ajoutée plus tard, lui est fermée.
 */
export const DEMO_ROUTES: ReadonlySet<string> = new Set([
  // Écran Planning.
  'GET /api/v1/demo/session',
  'POST /api/v1/demo/session/reset',
  'GET /api/v1/sites',
  'GET /api/v1/sites/:siteId',
  'GET /api/v1/sites/:siteId/positions',
  'GET /api/v1/sites/:siteId/shift-templates',
  'GET /api/v1/skills',
  'GET /api/v1/employees',
  'GET /api/v1/absences',
  'GET /api/v1/absence-valuations',
  'GET /api/v1/coverage-needs',
  'GET /api/v1/sites/:siteId/rule-parameters',
  // Modifications du scénario.
  'POST /api/v1/employees/:employeeId/absences',
  'PUT /api/v1/employees/:employeeId/absences/:absenceId',
  'DELETE /api/v1/employees/:employeeId/absences/:absenceId',
  'PUT /api/v1/employees/:employeeId/absence-days/:date',
  'PUT /api/v1/coverage-needs',
  'PUT /api/v1/sites/:siteId/shift-templates/:shiftTemplateId',
  'PUT /api/v1/sites/:siteId/rule-parameters',
  // Import d'une équipe (US-096).
  'POST /api/v1/demo/scenario-import/check',
  'POST /api/v1/demo/scenario-import',
  // Accord donné à un assistant (#168).
  'POST /api/v1/assistant-authorizations/:authorizationId/approval',
  // Calcul et suivi.
  'POST /api/v1/schedule-generations',
  'GET /api/v1/schedule-generations',
  'GET /api/v1/schedule-generations/:generationId',
  'GET /api/v1/schedule-generations/:generationId/events',
  // Ajustement à la main (US-070).
  'POST /api/v1/schedule-generations/:generationId/adjustment-checks',
  // Brouillon des ajustements (US-073).
  'GET /api/v1/schedule-generations/:generationId/draft',
  'POST /api/v1/schedule-generations/:generationId/draft/adjustments',
  'POST /api/v1/schedule-generations/:generationId/draft/undo',
  'POST /api/v1/schedule-generations/:generationId/draft/redo',
  'POST /api/v1/schedule-generations/:generationId/draft/abandon',
  // Changements proposés par un assistant, que le visiteur applique ou refuse (#168).
  'GET /api/v1/schedule-generations/:generationId/proposals',
  'POST /api/v1/adjustment-proposals/:proposalId/apply',
  'POST /api/v1/adjustment-proposals/:proposalId/dismiss',
]);

/** Serveur MCP : la seule route d'un assistant, et fermée à tout autre utilisateur. */
export const MCP_PATH = '/api/v1/mcp';

const READ_METHODS: ReadonlySet<string> = new Set(['GET', 'HEAD']);

/**
 * Limite un visiteur à ses routes, et ses écritures au site de la démonstration. Limite un
 * assistant au serveur MCP.
 */
export function demoRequestAuthorizer(allowedOrigin: string): RequestAuthorizer {
  return (actor, request) => {
    if (actor.roles.includes(ASSISTANT_ROLE)) {
      return isMcpRequest(request) && comesFromNoOtherSite(allowedOrigin, request);
    }
    if (!actor.roles.includes(DEMO_VISITOR_ROLE)) {
      return true;
    }
    return (
      DEMO_ROUTES.has(routeOf(request)) && (isRead(request) || comesFrom(allowedOrigin, request))
    );
  };
}

/**
 * Protection CSRF, en plus de `SameSite=Strict` : un navigateur envoie toujours `Origin` avec une
 * écriture. Absente, la requête est refusée comme une origine étrangère.
 */
export function comesFrom(allowedOrigin: string, request: Request): boolean {
  return request.headers.origin === allowedOrigin;
}

/**
 * Protection exigée par MCP contre la redirection DNS (DNS rebinding). Un assistant n'est pas un
 * navigateur : `Origin` absente est son cas ordinaire.
 */
function comesFromNoOtherSite(allowedOrigin: string, request: Request): boolean {
  return request.headers.origin === undefined || comesFrom(allowedOrigin, request);
}

export function isMcpRequest(request: Request): boolean {
  return pathOf(request) === MCP_PATH;
}

export function isRead(request: Request): boolean {
  return READ_METHODS.has(request.method);
}

/** Méthode et modèle de la route : `GET /api/v1/sites/:siteId`. */
export function routeOf(request: Request): string {
  return `${request.method} ${pathOf(request)}`;
}

function pathOf(request: Request): string {
  const route = request.route as { path?: string } | undefined;
  return `${request.baseUrl}${route?.path ?? ''}`;
}
