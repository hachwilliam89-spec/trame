import { bootstrapApplication } from '@angular/platform-browser';
import {
  DemoApi,
  DemoVisit,
  KeycloakDriver,
  WebSession,
  loadWebConfiguration,
} from '@trame/web/auth/data-access';
import {
  ComparisonState,
  DiagnosticApi,
  DiagnosticState,
  PlanningApi,
  PlanningState,
  ScenarioState,
  planningReturnAddress,
} from '@trame/web/scheduling/data-access';
import {
  ScenarioFileReader,
  ScenarioImport,
  ScenarioImportApi,
  startScenarioFileWorker,
} from '@trame/web/demo/data-access';
import { appConfig } from './app/app.config';
import { App } from './app/app';
import { browserStorage } from './app/browser-storage';

async function startApplication(): Promise<void> {
  const configuration = await loadWebConfiguration();
  const session = new WebSession(
    new KeycloakDriver(configuration, location.origin + '/oidc-callback'),
  );
  // Le SDK valide le callback et nettoie l'URL avant le démarrage du routeur Angular.
  await session.initialize();
  const demo = new DemoVisit(
    new DemoApi(configuration.apiBasePath),
    session,
    () => crypto.randomUUID(),
    configuration.isDemoOpen,
  );
  await demo.restore();
  // Keycloak revient toujours ici. On restaure le planning ou la comparaison demandés avant.
  if (location.pathname === '/oidc-callback') {
    history.replaceState(null, '', planningReturnAddress(browserStorage()));
  }
  const diagnostic = new DiagnosticState(
    new DiagnosticApi(() => session.token(), configuration.apiBasePath),
    browserStorage(),
    () => crypto.randomUUID(),
  );
  const planningApi = new PlanningApi(() => session.token(), configuration.apiBasePath);
  const planning = new PlanningState(planningApi, () => crypto.randomUUID());
  const comparison = new ComparisonState(planningApi);
  const scenario = new ScenarioState(planningApi);
  const scenarioImport = new ScenarioImport(
    new ScenarioFileReader(startScenarioFileWorker),
    new ScenarioImportApi(configuration.apiBasePath),
    demo,
    () => crypto.randomUUID(),
  );
  await bootstrapApplication(App, {
    ...appConfig,
    providers: [
      ...appConfig.providers,
      { provide: WebSession, useValue: session },
      { provide: DemoVisit, useValue: demo },
      { provide: ScenarioImport, useValue: scenarioImport },
      { provide: DiagnosticState, useValue: diagnostic },
      { provide: PlanningState, useValue: planning },
      { provide: ComparisonState, useValue: comparison },
      { provide: ScenarioState, useValue: scenario },
    ],
  });
}
void startApplication().catch(() => {
  const root = document.querySelector('tr-root');
  if (root !== null)
    root.textContent =
      'Trame ne peut pas démarrer. Vérifiez sa configuration puis rechargez la page.';
});
