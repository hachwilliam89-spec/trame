import type { Provider } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import {
  DemoApi,
  DemoVisit,
  KeycloakDriver,
  LastSpace,
  WebSession,
  loadWebConfiguration,
  openLastSpace,
} from '@trame/web/auth/data-access';
import {
  AdjustmentApi,
  AdjustmentState,
  ComparisonState,
  DiagnosticApi,
  DiagnosticState,
  PlanningApi,
  PlanningState,
  ProposalApi,
  ProposalState,
  ScenarioState,
  planningReturnAddress,
  rememberPlanningReturn,
} from '@trame/web/scheduling/data-access';
import {
  AssistantAuthorization,
  AssistantAuthorizationApi,
  ScenarioFileReader,
  ScenarioImport,
  ScenarioImportApi,
  startScenarioFileWorker,
} from '@trame/web/demo/data-access';
import { appConfig } from './app/app.config';
import { App } from './app/app';
import { browserStorage } from './app/browser-storage';
import { isAuthorizationAddress } from './app/public-pages';

const SIGN_IN_RETURN_PATH = '/oidc-callback';

async function startApplication(): Promise<void> {
  const configuration = await loadWebConfiguration();
  const session = new WebSession(
    new KeycloakDriver(configuration, location.origin + SIGN_IN_RETURN_PATH),
  );
  const demo = new DemoVisit(
    new DemoApi(configuration.apiBasePath),
    session,
    () => crypto.randomUUID(),
    configuration.isDemoOpen,
  );
  const lastSpace = new LastSpace(() => localStorage);
  const isSignInReturn = location.pathname === SIGN_IN_RETURN_PATH;
  // Le SDK valide le callback et nettoie l'URL avant le démarrage du routeur Angular.
  const opening = await openLastSpace({
    session,
    demo,
    lastSpace,
    isSignInReturn,
    asksVisitor: isAuthorizationAddress(location.pathname),
    beforeLeaving: () =>
      rememberPlanningReturn(browserStorage(), location.pathname, location.search),
  });
  if (opening === 'leaving') return;
  // Keycloak revient toujours ici. On restaure la page demandée avant.
  if (isSignInReturn) {
    history.replaceState(null, '', planningReturnAddress(browserStorage()));
  }
  const diagnostic = new DiagnosticState(
    new DiagnosticApi(() => session.token(), configuration.apiBasePath),
    browserStorage(),
    () => crypto.randomUUID(),
  );
  const planningApi = new PlanningApi(() => session.token(), configuration.apiBasePath);
  const planning = new PlanningState(planningApi, () => crypto.randomUUID());
  const adjustments = new AdjustmentState(
    new AdjustmentApi(() => session.token(), configuration.apiBasePath),
  );
  const proposals = new ProposalState(
    new ProposalApi(() => session.token(), configuration.apiBasePath),
  );
  const comparison = new ComparisonState(planningApi);
  const scenario = new ScenarioState(planningApi);
  await bootstrapApplication(App, {
    ...appConfig,
    providers: [
      ...appConfig.providers,
      { provide: WebSession, useValue: session },
      { provide: DemoVisit, useValue: demo },
      { provide: LastSpace, useValue: lastSpace },
      ...demoProviders(demo, configuration.apiBasePath),
      { provide: DiagnosticState, useValue: diagnostic },
      { provide: PlanningState, useValue: planning },
      { provide: AdjustmentState, useValue: adjustments },
      { provide: ProposalState, useValue: proposals },
      { provide: ComparisonState, useValue: comparison },
      { provide: ScenarioState, useValue: scenario },
    ],
  });
}

/** Ce que seule la démonstration propose : importer une équipe, autoriser un assistant. */
function demoProviders(demo: DemoVisit, apiBasePath: string): Provider[] {
  const scenarioImport = new ScenarioImport(
    new ScenarioFileReader(startScenarioFileWorker),
    new ScenarioImportApi(apiBasePath),
    demo,
    () => crypto.randomUUID(),
  );
  const authorization = new AssistantAuthorization(
    new AssistantAuthorizationApi(apiBasePath),
    demo,
  );
  return [
    { provide: ScenarioImport, useValue: scenarioImport },
    { provide: AssistantAuthorization, useValue: authorization },
  ];
}

void startApplication().catch(() => {
  const root = document.querySelector('tr-root');
  if (root !== null)
    root.textContent =
      'Trame ne peut pas démarrer. Vérifiez sa configuration puis rechargez la page.';
});
