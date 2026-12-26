import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  chromium,
  devices,
  firefox,
  webkit,
  type Browser,
  type Locator,
  type Page,
} from 'playwright';
import AxeBuilder from '@axe-core/playwright';
import { compose, type ComposeOptions } from './lib/compose';
import {
  loadDemo,
  reserveFreePort,
  runPrisma,
  startApi,
  startStack,
  queryDatabase,
  type ApiProcess,
  type LoadedDemo,
} from './lib/dev-stack';
import { createTestCertificate } from './lib/test-certificate';
import { startWebServer } from './lib/web-test-server';
import { startDiagnosticProcesses, startEngineApi } from './lib/diagnostic-processes';
import { allowDevClientOrigin } from './lib/keycloak-container';
import { launchTestBrowser } from './lib/test-browser';

/** Organisation des comptes de développement (`infra/keycloak/trame-realm.json`). */
const DEV_ORGANIZATION_ID = '019a4ac0-0000-7000-8000-000000000001';

/** Le modèle d'import, où un repère est remplacé par « Julie Martin » (US-096). */
const FILE_WITH_A_NAME = fileURLToPath(
  new URL('../../libs/web/demo/data-access/src/lib/fixtures/nom-de-salarie.xlsx', import.meta.url),
);

describe('Front Guidé construit et chaîne réelle', () => {
  let demo: LoadedDemo;
  let stack: ComposeOptions;
  let api: ApiProcess;
  let databaseUrl: string;
  let web: Awaited<ReturnType<typeof startWebServer>>;
  let demoWeb: Awaited<ReturnType<typeof startWebServer>>;
  let workers: Awaited<ReturnType<typeof startDiagnosticProcesses>>;
  let engine: Awaited<ReturnType<typeof startEngineApi>>;
  beforeAll(async () => {
    const webPort = await reserveFreePort();
    const databasePort = await reserveFreePort();
    const keycloakPort = await reserveFreePort();
    const amqpPort = await reserveFreePort();
    stack = {
      projectName: 'trame-web-' + process.pid,
      overrides: {
        POSTGRES_PORT: String(databasePort),
        KEYCLOAK_PORT: String(keycloakPort),
        RABBITMQ_PORT: String(amqpPort),
        RABBITMQ_MANAGEMENT_PORT: String(await reserveFreePort()),
        KEYCLOAK_DEV_REDIRECT_URI: `http://127.0.0.1:${webPort}/oidc-callback`,
        KEYCLOAK_DEV_WEB_ORIGIN: `http://127.0.0.1:${webPort}`,
      },
    };
    databaseUrl = `postgresql://trame:trame@127.0.0.1:${databasePort}/trame`;
    const issuerOrigin = 'http://127.0.0.1:' + keycloakPort;
    await startStack(stack);
    await runPrisma(['migrate', 'deploy'], databaseUrl);
    const demoPort = await reserveFreePort();
    const enginePort = await reserveFreePort();
    engine = await startEngineApi(enginePort);
    api = await startApi(await reserveFreePort(), databaseUrl, issuerOrigin + '/realms/trame', {
      DEMO_ORIGIN: `https://127.0.0.1:${demoPort}`,
      // Le planning initial, puis une seule optimisation : la suivante dépasse le quota.
      DEMO_GENERATIONS_PER_HOUR: '1',
      ENGINE_URL: `http://127.0.0.1:${enginePort}`,
    });
    demoWeb = await startWebServer({
      port: demoPort,
      apiOrigin: new URL(api.baseUrl).origin,
      issuerOrigin,
      demoCertificate: await createTestCertificate(),
    });
    await allowDevClientOrigin(issuerOrigin, demoWeb.origin);
    web = await startWebServer({
      port: webPort,
      apiOrigin: new URL(api.baseUrl).origin,
      issuerOrigin,
    });
    workers = await startDiagnosticProcesses({
      databaseUrl,
      amqpUrl: `amqp://trame:trame@127.0.0.1:${amqpPort}`,
    });
    demo = await loadDemo(databaseUrl, DEV_ORGANIZATION_ID);
  });
  afterAll(async () => {
    await workers?.stop();
    await demoWeb?.stop();
    await web?.stop();
    await api?.stop();
    await engine?.stop();
    if (stack) await compose(['down', '--volumes'], stack);
  });
  async function login(page: Page, role: string) {
    const traffic: string[] = [];
    page.on('requestfailed', (request) =>
      traffic.push(new URL(request.url()).pathname + ': ' + request.failure()?.errorText),
    );
    page.on('response', (response) => {
      if (new URL(response.url()).pathname.endsWith('/token'))
        traffic.push('token HTTP ' + response.status());
    });
    await page.addInitScript(() =>
      document.addEventListener('securitypolicyviolation', (event) =>
        console.warn('CSP ' + event.violatedDirective),
      ),
    );
    page.on('console', (message) => {
      if (message.text().startsWith('CSP ')) traffic.push(message.text());
    });
    await page.goto(web.origin);
    await page.getByRole('button', { name: 'Se connecter', exact: true }).click();
    await page.locator('#username').fill('dev-' + role);
    await page.locator('#password').fill('trame-local-only');
    await page.locator('#kc-login').click();
    await page.waitForURL((url) => url.origin === web.origin && url.pathname !== '/oidc-callback');
    // Un manager arrive sur le planning ; ces parcours portent sur le diagnostic.
    await page.getByRole('link', { name: 'Diagnostic', exact: true }).click();
    await page
      .getByRole('heading', { name: 'Tester le moteur', exact: true })
      .waitFor({ timeout: 8000 })
      .catch(async () => {
        throw new Error(
          'Retour de connexion : ' +
            (await page.locator('body').innerText()) +
            '\n' +
            traffic.join('\n'),
        );
      });
  }
  async function noViolations(page: Page) {
    const result = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
      .analyze();
    expect(result.violations).toEqual([]);
  }
  for (const [name, browserType] of [
    ['Chromium', chromium],
    ['Firefox', firefox],
    ['WebKit', webkit],
  ] as const) {
    it(`${name} : connexion, calcul Python, résultat conservé et accessibilité`, async () => {
      const browser: Browser = await launchTestBrowser(browserType);
      const context = await browser.newContext();
      const page = await context.newPage();
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      try {
        await page.goto(web.origin);
        await noViolations(page);
        await page.emulateMedia({ colorScheme: 'dark' });
        await noViolations(page);
        await page.emulateMedia({ colorScheme: 'light' });
        await login(page, 'manager');
        await page.getByRole('button', { name: 'Tester le moteur', exact: true }).click();
        await page
          .getByRole('heading', { name: 'Les trois tâches ont été affectées.', exact: true })
          .waitFor({ timeout: 25_000 });
        expect(await page.getByRole('cell', { name: 'Poste 2', exact: true }).count()).toBe(1);
        const rendering = await page.locator('tr-assignment-weave').evaluate((element) => {
          const thread = element.querySelector('path');
          if (!thread) throw new Error('Affectation sans fil visible');
          const style = getComputedStyle(thread);
          return {
            fill: style.fill,
            stroke: style.stroke,
            width: element.getBoundingClientRect().width,
          };
        });
        expect(rendering.fill).toBe('none');
        expect(rendering.stroke).not.toBe('none');
        expect(rendering.width).toBeLessThanOrEqual(520);
        expect(
          await page
            .locator('.fact dd')
            .first()
            .evaluate((element) => getComputedStyle(element).textAlign),
        ).toBe('left');
        // Les polices du design system sont servies par le site : la CSP refuserait toute autre origine.
        // fonts.check() répond « vrai » quand aucune police ne porte ce nom : on charge pour de bon.
        const loadedFaces = await page.evaluate(async () => {
          async function countLoaded(font: string): Promise<number> {
            try {
              const faces = await document.fonts.load(font);
              return faces.filter((face) => face.status === 'loaded').length;
            } catch {
              return 0;
            }
          }
          return {
            text: await countLoaded('14px "IBM Plex Sans"'),
            titles: await countLoaded('600 30px "Bricolage Grotesque Variable"'),
            data: await countLoaded('500 20px "IBM Plex Mono"'),
          };
        });
        expect(loadedFaces.text).toBeGreaterThan(0);
        expect(loadedFaces.titles).toBeGreaterThan(0);
        expect(loadedFaces.data).toBeGreaterThan(0);
        await noViolations(page);
        const stored = await page.evaluate(() => ({ ...sessionStorage, ...localStorage }));
        expect(JSON.stringify(stored)).not.toMatch(/eyJ[a-zA-Z0-9_-]+\.eyJ/);
        expect(page.url()).not.toContain('access_token');
        await page.reload();
        await page
          .getByRole('heading', { name: 'Les trois tâches ont été affectées.', exact: true })
          .waitFor({ timeout: 15_000 });
        let logoutMethod: string | undefined;
        let hintInUrl = false;
        page.on('request', (request) => {
          const url = new URL(request.url());
          if (url.pathname.endsWith('/protocol/openid-connect/logout')) {
            logoutMethod = request.method();
            hintInUrl = url.searchParams.has('id_token_hint');
          }
        });
        await logoutFrom(page, 'Mon espace');
        await page
          .getByRole('button', { name: 'Se connecter', exact: true })
          .waitFor({ timeout: 15000 });
        expect(logoutMethod).toBe('POST');
        expect(hintInUrl).toBe(false);
        expect(errors).toEqual([]);
      } finally {
        await browser.close();
      }
    }, 90_000);
  }
  for (const [name, browserType] of [
    ['Chromium', chromium],
    ['Firefox', firefox],
    ['WebKit', webkit],
  ] as const) {
    it(`${name} : un visiteur essaie la démo sans compte, puis revient au scénario initial (US-021)`, async () => {
      const browser: Browser = await launchTestBrowser(browserType);
      const context = await browser.newContext({ ignoreHTTPSErrors: true });
      const page = await context.newPage();
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      try {
        await page.goto(demoWeb.origin);
        await noViolations(page);
        await page.getByRole('button', { name: 'Essayer la démo' }).click();
        await page.waitForURL((url) => url.pathname === '/planning');
        const firstAddress = page.url();
        const bar = page.getByRole('region', { name: 'Votre démonstration' });
        await bar.getByText('données fictives').waitFor();
        await page.locator('.week-grid').waitFor({ timeout: 60_000 });
        await noViolations(page);

        await page.reload();
        await page.locator('.week-grid').waitFor();
        expect(page.url()).toBe(firstAddress);

        await page.setViewportSize({ width: 360, height: 740 });
        const loginButton = bar.getByRole('button', { name: 'Se connecter', exact: true });
        await bar.getByRole('button', { name: 'Revenir au scénario initial' }).first().focus();
        await page.keyboard.press('Tab');
        expect(await loginButton.evaluate((element) => element === document.activeElement)).toBe(
          true,
        );
        expect(await loginButton.evaluate(isWithinWindow)).toBe(true);
        expect(await overflowsHorizontally(page)).toBe(false);
        await noViolations(page);

        await page.setViewportSize({ width: 390, height: 844 });
        await page.emulateMedia({ colorScheme: 'dark' });
        const opener = bar.getByRole('button', { name: 'Revenir au scénario initial' }).first();
        await opener.click();
        const dialog = page.getByRole('dialog', { name: 'Revenir au scénario initial ?' });
        await dialog.waitFor();
        await noViolations(page);
        await page.keyboard.press('Escape');
        await dialog.waitFor({ state: 'hidden' });
        expect(await overflowsHorizontally(page)).toBe(false);

        await opener.click();
        await dialog.getByRole('button', { name: 'Revenir au scénario initial' }).click();
        await page.waitForURL((url) => url.href !== firstAddress);
        await page.locator('.week-grid').waitFor({ timeout: 60_000 });
        expect(errors).toEqual([]);
      } finally {
        await browser.close();
      }
    }, 180_000);
  }

  const ASSISTANT_CALLBACK = 'https://claude.ai/api/mcp/auth_callback';

  /** L'adresse qu'ouvre Claude quand le visiteur choisit « Connecter ». */
  function assistantAuthorizationUrl(origin: string): string {
    const query = new URLSearchParams({
      client_id: 'https://claude.ai/oauth/mcp-oauth-client-metadata',
      redirect_uri: ASSISTANT_CALLBACK,
      response_type: 'code',
      scope: 'demo:read demo:propose',
      state: 'etat-du-client',
      resource: `${origin}/api/v1/mcp`,
      code_challenge: 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
      code_challenge_method: 'S256',
    });
    return `${origin}/api/v1/oauth/auth?${query.toString()}`;
  }

  for (const [name, browserType] of [
    ['Chromium', chromium],
    ['Firefox', firefox],
    ['WebKit', webkit],
  ] as const) {
    it(`${name} : un visiteur ouvre une démo, puis autorise Claude à la lire (#168)`, async () => {
      const browser: Browser = await launchTestBrowser(browserType);
      const context = await browser.newContext({
        ignoreHTTPSErrors: true,
        viewport: { width: 390, height: 844 },
      });
      let assistantReturn = '';
      // Playwright n'intercepte pas l'arrivée d'une redirection : elle est lue ici sans être suivie,
      // et le navigateur ne joint jamais le vrai claude.ai.
      await context.route('**/api/v1/oauth/auth/*', async (route) => {
        const response = await route.fetch({ maxRedirects: 0 });
        assistantReturn = response.headers()['location'] ?? '';
        await route.fulfill({ body: 'Retour dans Claude' });
      });
      const page = await context.newPage();
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      try {
        await page.goto(assistantAuthorizationUrl(demoWeb.origin));
        await page.getByRole('heading', { name: 'Ouvrez une démo pour continuer' }).waitFor();
        await noViolations(page);

        await page.getByRole('button', { name: 'Ouvrir une démo' }).click();
        await page.getByRole('heading', { name: 'Autoriser Claude sur ma démo ?' }).waitFor();
        await noViolations(page);
        expect(await overflowsHorizontally(page)).toBe(false);
        await page.emulateMedia({ colorScheme: 'dark' });
        await noViolations(page);

        await page.getByRole('button', { name: 'Autoriser', exact: true }).click();
        await page.getByText('Retour dans Claude').waitFor();
        const { origin, pathname, searchParams } = new URL(assistantReturn);
        expect(origin + pathname).toBe(ASSISTANT_CALLBACK);
        expect(searchParams.get('state')).toBe('etat-du-client');
        expect(searchParams.get('code')).toBeTruthy();
        expect(errors).toEqual([]);
      } finally {
        await browser.close();
      }
    }, 90_000);
  }

  /** La bulle tient dans l'écran et ne cache pas l'élément qu'elle montre. */
  async function guideHidesItsTarget(page: Page): Promise<boolean> {
    return page.evaluate(() => {
      const bubble = document.querySelector('tr-guide-bubble')?.getBoundingClientRect();
      const target = document.querySelector('[data-guide-active]')?.getBoundingClientRect();
      if (bubble === undefined || target === undefined) return true;
      const isBeside = bubble.right <= target.left || bubble.left >= target.right;
      const isAboveOrBelow = bubble.bottom <= target.top || bubble.top >= target.bottom;
      const isTargetOnScreen = target.top >= 0 && target.bottom <= innerHeight;
      return !(isBeside || isAboveOrBelow) || !isTargetOnScreen;
    });
  }

  for (const [name, browserType, viewport] of [
    ['Chromium', chromium, { width: 360, height: 740 }],
    ['Firefox', firefox, { width: 1280, height: 860 }],
    ['WebKit', webkit, { width: 390, height: 844 }],
  ] as const) {
    it(`${name} : un visiteur accomplit la mission du guide, jusqu’au vrai résultat (US-097)`, async () => {
      const browser: Browser = await launchTestBrowser(browserType);
      const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport });
      const page = await context.newPage();
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      const guide = page.getByRole('region', { name: 'Guide', exact: true });
      const reachStep = async (step: number) => {
        await guide.getByText(`Étape ${step} sur 5`).waitFor();
        await expect.poll(() => guideHidesItsTarget(page)).toBe(false);
        expect(await overflowsHorizontally(page)).toBe(false);
      };
      try {
        await page.goto(demoWeb.origin);
        await page.getByRole('button', { name: 'Essayer la démo' }).click();
        await guide.getByText('Il manque quelqu’un mardi !').waitFor({ timeout: 60_000 });
        await noViolations(page);

        await guide.getByRole('button', { name: 'Commencer' }).click();
        await reachStep(1);
        await guide.getByRole('button', { name: 'Suivant' }).click();
        await reachStep(2);
        await page.getByRole('button', { name: 'Modifier le scénario', exact: true }).click();
        await reachStep(3);

        await page.reload();
        await reachStep(3);
        await page.getByRole('button', { name: 'Déclarer l’absence', exact: true }).click();
        await reachStep(4);
        await noViolations(page);
        await guide.getByRole('button', { name: 'Oui' }).click();
        await optimise(page);
        await reachStep(5);
        await guide.getByText('Mardi est de nouveau complet.').waitFor();
        await guide.getByText('Vous aviez vu juste.').waitFor();
        await noViolations(page);

        await guide.getByRole('button', { name: 'Terminer' }).click();
        await page.goBack();
        await page.getByRole('button', { name: 'Guide', exact: true }).click();
        await page.getByRole('dialog', { name: 'Revenir au scénario initial ?' }).waitFor();
        expect(await guide.count()).toBe(0);
        expect(errors).toEqual([]);
      } finally {
        await browser.close();
      }
    }, 180_000);
  }

  // Chromium seul : la page est en HTTPS et le Keycloak de test en HTTP, ce que WebKit refuse.
  it('se connecte depuis la démonstration, puis la reprend après la déconnexion (US-021)', async () => {
    const browser: Browser = await launchTestBrowser(chromium);
    const context = await browser.newContext({ ignoreHTTPSErrors: true });
    const page = await context.newPage();
    const bar = page.getByRole('region', { name: 'Votre démonstration' });
    const loginButton = bar.getByRole('button', { name: 'Se connecter', exact: true });
    const accountMenu = spaceMenu(page, 'Mon espace');
    const accountHome = page.getByRole('combobox', { name: 'Site', exact: true });
    try {
      await page.goto(demoWeb.origin);
      await page.getByRole('button', { name: 'Essayer la démo' }).click();
      await page.locator('.week-grid').waitFor({ timeout: 60_000 });
      await declineGuide(page);
      const demoAddress = page.url();
      const demoSiteId = new URL(demoAddress).searchParams.get('site') ?? '';
      const demoEnd = await bar.getByText('disponibles jusqu’au').innerText();
      await addOneForklift(page);
      await page.getByText('1 modification').first().waitFor();

      await loginButton.press('Enter');
      await page.locator('#username').waitFor();
      await page.goBack();
      await page.locator('.week-grid').waitFor();
      expect(page.url()).toBe(demoAddress);

      await loginButton.click();
      await page.locator('#username').fill('dev-manager');
      await page.locator('#password').fill('trame-local-only');
      await page.locator('#kc-login').click();
      await accountHome.waitFor();
      expect(new URL(page.url()).pathname).toBe('/planning');
      expect(await bar.count()).toBe(0);
      expect(await page.getByText('Espace de démonstration', { exact: true }).count()).toBe(0);
      await noViolations(page);

      await page.getByRole('link', { name: 'Diagnostic', exact: true }).click();
      // Le cookie de la démonstration est encore là : seul le compte doit compter.
      const accountRequest = page.waitForRequest((request) => request.url().includes('/sites?'));
      await page.getByRole('link', { name: 'Planning', exact: true }).click();
      const authorization = (await (await accountRequest).headerValue('authorization')) ?? '';
      expect(authorization).toMatch(/^Bearer /);
      const demoSite = await context.request.get(`${demoWeb.origin}/api/v1/sites/${demoSiteId}`, {
        headers: { authorization },
      });
      expect(demoSite.status()).toBe(404);

      const accountPlanning = `${demoWeb.origin}/planning?site=${demo.siteId}&semaine=${demo.weekStartsOn}`;
      await page.goto(accountPlanning);
      await accountMenu.waitFor();
      await page.reload();
      await accountMenu.waitFor();
      expect(page.url()).toBe(accountPlanning);
      expect(await bar.count()).toBe(0);
      const stored = await page.evaluate(() => ({ ...sessionStorage, ...localStorage }));
      expect(stored['trame.espace']).toBe('compte');
      expect(JSON.stringify(stored)).not.toMatch(/eyJ[a-zA-Z0-9_-]+\.eyJ/);

      await logoutFrom(page, 'Mon espace');
      const resumeButton = page.getByRole('button', { name: 'Reprendre ma démo' });
      await resumeButton.waitFor();
      await noViolations(page);
      await page.reload();
      await resumeButton.waitFor();
      expect(await accountMenu.count()).toBe(0);

      await resumeButton.click();
      await page.locator('.week-grid').waitFor();
      expect(page.url()).toBe(demoAddress);
      expect(await bar.getByText('disponibles jusqu’au').innerText()).toBe(demoEnd);
      await page.getByRole('button', { name: 'Modifier le scénario', exact: true }).click();
      await page.getByText('1 modification').first().waitFor();

      await loginButton.click();
      await page.locator('#username').fill('dev-manager');
      await page.locator('#password').fill('trame-local-only');
      await page.locator('#kc-login').click();
      await accountHome.waitFor();
      await queryDatabase(
        databaseUrl,
        `UPDATE demo.sessions
         SET created_at = now() - interval '25 hours', expires_at = now() - interval '1 hour'`,
      );
      await page.getByRole('link', { name: 'Diagnostic', exact: true }).click();
      await page.getByRole('link', { name: 'Planning', exact: true }).click();
      // La liste des sites du compte est chargée : sa session n'a pas pris fin avec la démonstration.
      await page
        .getByRole('option', { name: 'Entrepôt de démonstration' })
        .waitFor({ state: 'attached' });
      await logoutFrom(page, 'Mon espace');
      await page.getByRole('button', { name: 'Essayer la démo' }).waitFor();
      expect(await page.getByRole('button', { name: 'Se connecter', exact: true }).count()).toBe(2);
    } finally {
      await browser.close();
    }
  }, 180_000);

  it('rouvre l’espace du compte, ou dit pourquoi elle ne le peut pas (US-021)', async () => {
    const browser: Browser = await launchTestBrowser(chromium);
    const context = await browser.newContext({ ignoreHTTPSErrors: true });
    const firstPage = await context.newPage();
    const path = `/planning?site=${demo.siteId}&semaine=${demo.weekStartsOn}`;
    try {
      await firstPage.goto(demoWeb.origin);
      await firstPage.getByRole('button', { name: 'Essayer la démo' }).click();
      await firstPage.locator('.week-grid').waitFor({ timeout: 60_000 });
      await firstPage.getByRole('button', { name: 'Se connecter', exact: true }).click();
      await signInAsManager(firstPage);
      await spaceMenu(firstPage, 'Mon espace').waitFor();
      await firstPage.close();

      // Nouvelle visite : la session Keycloak est encore ouverte.
      const page = await context.newPage();
      const hero = page.locator('.landing-hero');
      await page.goto(demoWeb.origin + path);
      await spaceMenu(page, 'Mon espace').waitFor();
      expect(page.url()).toBe(demoWeb.origin + path);

      const configuration = '**/.well-known/openid-configuration';
      await page.route(configuration, (route) => route.abort());
      await page.reload();
      await hero.getByText('Connexion indisponible').waitFor();
      await hero.getByRole('button', { name: 'Reprendre ma démo' }).waitFor();
      await noViolations(page);
      await page.unroute(configuration);

      // Sans ses cookies, Keycloak ne connaît plus la session : comme à son expiration.
      await context.clearCookies({ name: /^(AUTH_SESSION|KEYCLOAK|KC_)/ });
      await page.reload();
      await hero.getByText('Votre session a expiré').waitFor();
      expect(await page.getByRole('region', { name: 'Votre démonstration' }).count()).toBe(0);
      await page.setViewportSize({ width: 360, height: 740 });
      expect(await overflowsHorizontally(page)).toBe(false);
      await noViolations(page);
      await hero.getByRole('button', { name: 'Se connecter', exact: true }).click();
      await signInAsManager(page);
      await spaceMenu(page, 'Mon espace').waitFor();
      expect(page.url()).toBe(demoWeb.origin + path);
    } finally {
      await browser.close();
    }
  }, 180_000);

  it('passe de son espace à la démo, puis revient, sans mélanger les deux (US-021)', async () => {
    const browser: Browser = await launchTestBrowser(chromium);
    const context = await browser.newContext({ ignoreHTTPSErrors: true });
    const page = await context.newPage();
    const bar = page.getByRole('region', { name: 'Votre démonstration' });
    const accountMenu = spaceMenu(page, 'Mon espace');
    const demoMenu = spaceMenu(page, 'La démo');
    try {
      await page.goto(demoWeb.origin);
      await page
        .locator('.landing-hero')
        .getByRole('button', { name: 'Se connecter', exact: true })
        .click();
      await signInAsManager(page);
      await accountMenu.waitFor();

      await page.setViewportSize({ width: 360, height: 740 });
      await accountMenu.press('Enter');
      const logoutButton = page.getByRole('button', { name: 'Se déconnecter', exact: true });
      await logoutButton.waitFor();
      expect(await overflowsHorizontally(page)).toBe(false);
      expect(await isWhollyOnScreen(logoutButton)).toBe(true);
      await noViolations(page);
      await page.keyboard.press('Tab');
      await page.keyboard.press('Escape');
      // La page se redessine juste après la touche : on attend la fermeture.
      await logoutButton.waitFor({ state: 'hidden' });
      expect(await accountMenu.evaluate((element) => element === document.activeElement)).toBe(
        true,
      );

      await accountMenu.click();
      const entry = page.waitForResponse(
        (response) =>
          response.url().endsWith('/demo/session') && response.request().method() === 'POST',
      );
      await page.getByRole('button', { name: /^La démo/ }).click();
      expect(await (await entry).request().headerValue('authorization')).toBeNull();
      await bar.waitFor();
      await page.locator('.week-grid').waitFor({ timeout: 60_000 });
      await declineGuide(page);
      const demoAddress = page.url();
      expect(demoAddress).not.toContain(demo.siteId);

      const demoAuthorizations: (string | undefined)[] = [];
      page.on('request', (request) => {
        const { pathname } = new URL(request.url());
        if (pathname.startsWith('/api/')) demoAuthorizations.push(request.headers().authorization);
      });
      await page.reload();
      await page.locator('.week-grid').waitFor();
      expect(page.url()).toBe(demoAddress);
      expect(demoAuthorizations.length).toBeGreaterThan(0);
      expect(demoAuthorizations.filter((value) => value !== undefined)).toEqual([]);
      page.removeAllListeners('request');
      await demoMenu.click();
      expect(await overflowsHorizontally(page)).toBe(false);
      await noViolations(page);
      await page.keyboard.press('Escape');

      // Une organisation sans site : le compte de test en a un, sa liste est donc vidée ici.
      await page.route('**/api/v1/sites?*', (route) =>
        route.fulfill({ json: { items: [], nextCursor: null } }),
      );
      await bar.getByRole('button', { name: 'Revenir à mon espace', exact: true }).click();
      await accountMenu.waitFor();
      expect(await bar.count()).toBe(0);
      await accountMenu.click();
      await page.getByRole('button', { name: /^La démo .*jusqu’au/ }).waitFor();
      await page.keyboard.press('Escape');
      await page.getByRole('heading', { name: 'Votre espace est encore vide' }).waitFor();
      expect(await overflowsHorizontally(page)).toBe(false);
      await noViolations(page);
      await page.getByRole('button', { name: 'Découvrir avec la démo', exact: true }).click();
      await bar.waitFor();
      expect(page.url()).toBe(demoAddress);

      await logoutFrom(page, 'La démo');
      const resumeButton = page.getByRole('button', { name: 'Reprendre ma démo' });
      await resumeButton.waitFor();
      await page.locator('.landing-hero').getByRole('button', { name: 'Se connecter' }).click();
      // Le formulaire revient : la session du compte est bien fermée.
      await page.locator('#username').waitFor();
    } finally {
      await browser.close();
    }
  }, 180_000);

  function spaceMenu(page: Page, space: 'Mon espace' | 'La démo'): Locator {
    return page.getByRole('button', { name: space, exact: true });
  }

  async function logoutFrom(page: Page, space: 'Mon espace' | 'La démo'): Promise<void> {
    await spaceMenu(page, space).click();
    await page.getByRole('button', { name: 'Se déconnecter', exact: true }).click();
  }

  async function signInAsManager(page: Page): Promise<void> {
    await page.locator('#username').fill('dev-manager');
    await page.locator('#password').fill('trame-local-only');
    await page.locator('#kc-login').click();
  }

  /** Le modèle, tel que le visiteur le télécharge, prêt à être choisi dans la fenêtre d'import. */
  async function downloadTemplate(page: Page) {
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('link', { name: 'Télécharger le modèle Excel' }).click(),
    ]);
    const chunks: Buffer[] = [];
    for await (const chunk of await download.createReadStream()) chunks.push(Buffer.from(chunk));
    return {
      name: download.suggestedFilename(),
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer: Buffer.concat(chunks),
    };
  }

  for (const [name, browserType] of [
    ['Chromium', chromium],
    ['Firefox', firefox],
    ['WebKit', webkit],
  ] as const) {
    it(`${name} : un visiteur importe son équipe depuis le modèle Excel (US-096)`, async () => {
      const browser: Browser = await launchTestBrowser(browserType);
      const context = await browser.newContext({ ignoreHTTPSErrors: true });
      const page = await context.newPage();
      const problems: string[] = [];
      const importRequests: string[] = [];
      page.on('pageerror', (error) => problems.push(error.message));
      page.on('request', (request) => {
        const { pathname } = new URL(request.url());
        if (pathname.includes('/scenario-import')) importRequests.push(pathname);
      });
      try {
        await page.goto(demoWeb.origin);
        await page.getByRole('button', { name: 'Essayer la démo' }).click();
        await page.locator('.week-grid').waitFor({ timeout: 60_000 });
        await declineGuide(page);
        const firstAddress = page.url();
        const opener = page.getByRole('button', { name: 'Importer un fichier Excel' });

        // Au clavier : la fenêtre s'ouvre, Échap la ferme et rend la main au bouton.
        await opener.focus();
        await page.keyboard.press('Enter');
        await page.getByRole('dialog', { name: 'Importer votre équipe' }).waitFor();
        await noViolations(page);
        await page.keyboard.press('Escape');
        await page.getByRole('dialog').waitFor({ state: 'hidden' });
        expect(await opener.evaluate((button) => button === document.activeElement)).toBe(true);

        await opener.click();
        const template = await downloadTemplate(page);
        const field = page.getByLabel('Fichier Excel rempli');
        await field.setInputFiles(FILE_WITH_A_NAME);
        const correction = page.getByRole('dialog', { name: '1 point à corriger' });
        await correction.getByText('Aucun nom.').waitFor();
        await noViolations(page);
        expect(importRequests).toEqual([]);

        await page.setViewportSize({ width: 390, height: 844 });
        await page.emulateMedia({ colorScheme: 'dark' });
        await field.setInputFiles(template);
        const confirmation = page.getByRole('dialog', { name: 'Remplacer votre scénario ?' });
        await confirmation.getByText('Absence prévue : 1 jour entier.').waitFor();
        await noViolations(page);
        expect(await overflowsHorizontally(page)).toBe(false);
        expect(page.url()).toBe(firstAddress);

        await confirmation.getByRole('button', { name: 'Remplacer et calculer' }).click();
        await page.waitForURL((url) => url.href !== firstAddress);
        await page.locator('.week-facts').waitFor({ timeout: 60_000 });
        expect(await page.locator('.week-facts dd').first().innerText()).toMatch(/^45\s*\/\s*45$/);
        await page.getByText('Salarié S01').first().waitFor();
        expect(problems).toEqual([]);
      } finally {
        await browser.close();
      }
    }, 180_000);
  }

  /** Hauteur des commandes visibles, sous le seuil de 44 px retenu pour le toucher. */
  async function smallTouchTargets(page: Page): Promise<string[]> {
    return page
      .locator('main :is(button, select, a[href], summary, .scenario-check):visible')
      .evaluateAll((controls) =>
        controls
          .map((control) => ({
            name: control.getAttribute('aria-label') ?? control.textContent?.trim() ?? '',
            height: Math.round(control.getBoundingClientRect().height),
          }))
          .filter((control) => control.height < 44)
          .map((control) => `${control.name} : ${control.height} px`),
      );
  }

  /** L'élément tient entièrement dans l'écran, sans défiler. */
  async function isWhollyOnScreen(element: Locator): Promise<boolean> {
    return element.evaluate((node) => {
      const box = node.getBoundingClientRect();
      return box.height > 0 && box.top >= 0 && box.bottom <= innerHeight;
    });
  }

  for (const [name, browserType, device] of [
    ['Chromium', chromium, devices['Galaxy S24']],
    ['WebKit', webkit, devices['iPhone 13']],
  ] as const) {
    it(`${name} : le visiteur lit et touche son planning sur téléphone (US-071)`, async () => {
      const browser: Browser = await launchTestBrowser(browserType);
      const context = await browser.newContext({ ...device, ignoreHTTPSErrors: true });
      const page = await context.newPage();
      try {
        await page.goto(demoWeb.origin);
        await page.getByRole('button', { name: 'Essayer la démo' }).tap();
        await page.locator('.week-grid').waitFor({ timeout: 60_000 });
        await declineGuide(page);
        const header = page.getByRole('banner');
        const headerHeight = await header.evaluate((node) => node.getBoundingClientRect().height);
        // Une seule ligne : le logo mesure 36 px, le sélecteur de thème 40 px.
        expect.soft(headerHeight).toBeLessThan(80);
        const firstFigure = page.locator('.week-facts dd').first();
        expect.soft(await isWhollyOnScreen(firstFigure)).toBe(true);
        expect.soft(await smallTouchTargets(page)).toEqual([]);

        const lastShift = page.locator('.week-grid .shift').last();
        await lastShift.tap();
        const detail = page.locator('.assignment-detail');
        await detail.getByText('de travail effectif').waitFor();
        expect.soft(await isWhollyOnScreen(detail)).toBe(true);
        await noViolations(page);
        // Le détail recouvre le bas de l'écran : un second appui le referme.
        await lastShift.tap();
        await page.locator('.assignment-detail:empty').waitFor({ state: 'attached' });
        expect(await overflowsHorizontally(page)).toBe(false);

        await page.getByRole('button', { name: 'Modifier le scénario', exact: true }).tap();
        for (const tab of ['Absences', 'Besoins', 'Créneaux', 'Règles']) {
          await page.getByRole('button', { name: tab, exact: true }).tap();
          expect.soft(await smallTouchTargets(page), tab).toEqual([]);
        }
        await noViolations(page);
        await page.getByRole('button', { name: 'Fermer', exact: true }).tap();

        await addOneForklift(page);
        await optimise(page);
        expect.soft(await smallTouchTargets(page), 'Comparaison').toEqual([]);
        await noViolations(page);
      } finally {
        await browser.close();
      }
    }, 180_000);
  }

  /** Une case modifiée apparaît en fondu : ses contrastes ne se mesurent qu'une fois posée. */
  async function changedCellsSettled(page: Page): Promise<void> {
    await page.locator('.changed-cell').first().waitFor();
    await page
      .locator('.changed-cell')
      .evaluateAll((cells) =>
        Promise.all(cells.flatMap((cell) => cell.getAnimations()).map(({ finished }) => finished)),
      );
  }

  /** Le premier créneau de l'équipe que le moteur accepte de confier à quelqu'un d'autre. */
  async function pickReplaceableShift(page: Page): Promise<Locator> {
    const panel = page.getByRole('region', { name: 'Ajuster à la main' });
    const shifts = page.locator('.employee-row .shift');
    const choices = panel.locator('.adjustment-choice');
    for (let index = 0; index < (await shifts.count()); index += 1) {
      await shifts.nth(index).click();
      await choices.or(panel.locator('.adjustment-refused')).first().waitFor();
      if ((await choices.count()) > 0) return choices.first();
      await panel.getByRole('button', { name: 'Retour', exact: true }).click();
    }
    throw new Error('Aucun créneau ne peut changer de main');
  }

  for (const [name, browserType, viewport] of [
    ['Chromium', chromium, { width: 360, height: 740 }],
    ['Firefox', firefox, { width: 1440, height: 900 }],
    ['WebKit', webkit, { width: 390, height: 844 }],
  ] as const) {
    it(`${name} : un visiteur ajuste son planning à la main, puis revient au calcul (US-072)`, async () => {
      const browser: Browser = await launchTestBrowser(browserType);
      const context = await browser.newContext({ viewport, ignoreHTTPSErrors: true });
      const page = await context.newPage();
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      try {
        await page.goto(demoWeb.origin);
        await page.getByRole('button', { name: 'Essayer la démo' }).click();
        await page.locator('.week-grid').waitFor({ timeout: 60_000 });
        const guide = page.locator('tr-guide-bubble');
        await guide.waitFor();

        await page.getByRole('button', { name: 'Ajuster à la main', exact: true }).click();
        const panel = page.getByRole('region', { name: 'Ajuster à la main' });
        await panel.waitFor();
        expect(await guide.isVisible()).toBe(false);
        await noViolations(page);
        // En vue Jour, seul le lundi est affiché : le mardi a toujours un remplaçant possible.
        const tuesday = page.getByRole('button', { name: /^Mar\. \d+/ });
        if (await tuesday.isVisible()) await tuesday.click();
        const choice = await pickReplaceableShift(page);
        await noViolations(page);
        await page.emulateMedia({ colorScheme: 'dark' });
        await noViolations(page);
        await page.emulateMedia({ colorScheme: 'light' });

        await choice.click();
        await panel.getByText('Ajustement enregistré').waitFor();
        await changedCellsSettled(page);
        expect(await overflowsHorizontally(page)).toBe(false);
        await noViolations(page);
        await page.getByText('Ajusté à la main · 1 ajustement').waitFor();

        await panel.getByRole('button', { name: 'Terminer', exact: true }).click();
        const opener = page.getByRole('button', { name: 'Ajuster à la main', exact: true });
        await opener.waitFor();
        expect(await opener.evaluate((element) => element === document.activeElement)).toBe(true);
        await page.reload();
        await page.getByText('Ajusté à la main · 1 ajustement').waitFor();

        await opener.click();
        await panel.getByRole('button', { name: 'Revenir au planning calculé' }).click();
        await panel.getByText('Planning calculé rétabli').waitFor();
        expect(await page.getByText(/Ajusté à la main · /).count()).toBe(0);
        expect(errors).toEqual([]);
      } finally {
        await browser.close();
      }
    }, 180_000);

    it(`${name} : un visiteur fait glisser une affectation, refusée puis enregistrée (US-072)`, async () => {
      const browser: Browser = await launchTestBrowser(browserType);
      const context = await browser.newContext({
        viewport: { width: 1440, height: 1200 },
        ignoreHTTPSErrors: true,
      });
      const page = await context.newPage();
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      try {
        await page.goto(demoWeb.origin);
        await page.getByRole('button', { name: 'Essayer la démo' }).click();
        await page.locator('.week-grid').waitFor({ timeout: 60_000 });
        await page.getByRole('button', { name: 'Ajuster à la main', exact: true }).click();
        const panel = page.getByRole('region', { name: 'Ajuster à la main' });
        await panel.waitFor();
        await pickReplaceableShift(page);
        // Le même créneau, mais à la souris : son bouton est resté choisi dans la grille.
        const shift = page.locator('.employee-row .shift[aria-pressed="true"]');
        const shiftLabel = (await shift.getAttribute('aria-label')) ?? '';
        const dragged = page.getByRole('button', { name: shiftLabel, exact: true });

        await dragged.hover();
        await page.mouse.down();
        await page.locator('.open-places th').hover();
        const refused = page.locator('td.cannot-drop').first();
        await refused.waitFor();
        await refused.hover();
        await refused.hover();
        await panel.getByText(/ : refusé$/).waitFor();
        await noViolations(page);
        await page.mouse.up();
        await panel.getByText('Ajustement refusé').waitFor();
        expect(await page.getByText(/Ajusté à la main · /).count()).toBe(0);

        await dragged.hover();
        await page.mouse.down();
        await page.locator('.open-places th').hover();
        const accepted = page.locator('td.can-drop').first();
        await accepted.waitFor();
        await accepted.hover();
        await accepted.hover();
        await page.mouse.up();
        await panel.getByText('Ajustement enregistré').waitFor();
        await page.getByText('Ajusté à la main · 1 ajustement').waitFor();
        expect(await page.locator('.drop-verdict').count()).toBe(0);
        expect(errors).toEqual([]);
      } finally {
        await browser.close();
      }
    }, 180_000);
  }

  it('ouvre directement les mentions légales, sans montrer l’accueil (US-093)', async () => {
    const browser: Browser = await launchTestBrowser(chromium);
    const context = await browser.newContext({ ignoreHTTPSErrors: true });
    const page = await context.newPage();
    try {
      await page.addInitScript(() => {
        const watcher = new MutationObserver(() => {
          if (document.querySelector('tr-landing-page') !== null) {
            sessionStorage.setItem('accueil-vu', 'oui');
          }
        });
        watcher.observe(document, { childList: true, subtree: true });
      });
      await page.goto(`${demoWeb.origin}/mentions-legales`);
      await page.getByRole('heading', { name: 'Mentions légales', level: 1 }).waitFor();
      expect(await page.evaluate(() => sessionStorage.getItem('accueil-vu'))).toBeNull();

      // Témoin : l'observateur voit bien l'accueil quand il s'affiche.
      await page.goto(demoWeb.origin);
      await page.getByRole('button', { name: 'Essayer la démo' }).waitFor();
      expect(await page.evaluate(() => sessionStorage.getItem('accueil-vu'))).toBe('oui');
    } finally {
      await browser.close();
    }
  }, 60_000);

  it('ouvre les mentions légales sans compte, puis ramène le visiteur à sa démonstration (US-093)', async () => {
    const browser: Browser = await launchTestBrowser(chromium);
    const context = await browser.newContext({ ignoreHTTPSErrors: true });
    const page = await context.newPage();
    const title = page.getByRole('heading', { name: 'Mentions légales', level: 1 });
    try {
      await page.goto(`${demoWeb.origin}/mentions-legales`);
      await title.waitFor();
      await noViolations(page);
      await page.setViewportSize({ width: 390, height: 844 });
      await page.emulateMedia({ colorScheme: 'dark' });
      await noViolations(page);
      expect(await overflowsHorizontally(page)).toBe(false);

      await page.getByRole('link', { name: 'Retour à l’accueil' }).click();
      await page.getByRole('button', { name: 'Essayer la démo' }).click();
      await page.locator('.week-grid').waitFor({ timeout: 60_000 });
      await declineGuide(page);
      const planningAddress = page.url();

      await page.getByRole('link', { name: 'Mentions légales' }).click();
      await title.waitFor();
      // Le lien est en bas du planning : la page doit s'ouvrir sur son titre.
      expect(await title.evaluate((element) => element.getBoundingClientRect().top)).toBeLessThan(
        844,
      );
      await noViolations(page);
      await page.getByRole('link', { name: 'Retour à la démonstration' }).click();
      await page.locator('.week-grid').waitFor();
      expect(page.url()).toBe(planningAddress);
    } finally {
      await browser.close();
    }
  }, 120_000);

  it('annonce au visiteur l’heure du prochain calcul quand son quota est atteint (US-021)', async () => {
    const browser: Browser = await launchTestBrowser(chromium);
    const context = await browser.newContext({ ignoreHTTPSErrors: true });
    const page = await context.newPage();
    try {
      await page.goto(demoWeb.origin);
      await page.getByRole('button', { name: 'Essayer la démo' }).click();
      await page.locator('.week-grid').waitFor({ timeout: 60_000 });
      await declineGuide(page);
      const planningAddress = page.url();
      await addOneForklift(page);
      await optimise(page);

      await page.goto(planningAddress);
      await addOneForklift(page);
      await page.getByRole('button', { name: 'Optimiser', exact: true }).click();
      await page
        .getByRole('status')
        .filter({ hasText: /Prochain calcul possible à \d{2}:\d{2}/ })
        .waitFor();
      await noViolations(page);
    } finally {
      await browser.close();
    }
  }, 180_000);

  it('explique au visiteur l’attente, un refus d’entrée et la fin de sa démonstration (US-021)', async () => {
    const browser: Browser = await launchTestBrowser(chromium);
    const context = await browser.newContext({ ignoreHTTPSErrors: true });
    const page = await context.newPage();
    try {
      await page.route('**/api/v1/demo/session', (route) =>
        route.request().method() === 'POST'
          ? route.fulfill({
              status: 503,
              contentType: 'application/problem+json',
              json: { type: 'tag:wkhach.dev,2026-11-02:trame:problem:demo-capacity-reached' },
            })
          : route.continue(),
      );
      await page.goto(demoWeb.origin);
      await page.getByRole('button', { name: 'Essayer la démo' }).click();
      await page.getByText('Toutes les démonstrations sont occupées').waitFor();
      await noViolations(page);
      await page.unroute('**/api/v1/demo/session');

      // Le moteur répond trop vite pour être observé : le calcul initial est tenu « en cours ».
      await page.route('**/api/v1/schedule-generations?*', async (route) => {
        const response = await route.fetch();
        const week = (await response.json()) as { latestAttempt: object };
        const latestAttempt = { ...week.latestAttempt, status: 'RUNNING', outcome: undefined };
        await route.fulfill({ response, json: { latestAttempt, latestSchedule: null } });
      });
      await page.route('**/api/v1/schedule-generations/*/events', () => undefined);
      await page.getByRole('button', { name: 'Essayer la démo' }).click();
      await page.getByRole('heading', { name: 'Trame calcule votre premier planning' }).waitFor();
      await noViolations(page);

      await page.unrouteAll({ behavior: 'ignoreErrors' });
      await queryDatabase(
        databaseUrl,
        `UPDATE demo.sessions
         SET created_at = now() - interval '25 hours', expires_at = now() - interval '1 hour'`,
      );
      await page.getByRole('link', { name: 'Semaine suivante' }).click();
      await page.getByText('Votre démonstration est terminée').waitFor();
      await noViolations(page);
    } finally {
      await browser.close();
    }
  }, 120_000);

  /** Le lien d'une semaine, ouvert avant la connexion : il doit survivre au retour de Keycloak. */
  async function openPlanningAsManager(page: Page): Promise<void> {
    const query = new URLSearchParams({ site: demo.siteId, semaine: demo.weekStartsOn });
    await page.goto(`${web.origin}/planning?${query.toString()}`);
    await page.getByRole('button', { name: 'Se connecter', exact: true }).click();
    await page.locator('#username').fill('dev-manager');
    await page.locator('#password').fill('trame-local-only');
    await page.locator('#kc-login').click();
    await page.waitForURL(
      (url) => url.pathname === '/planning' && url.searchParams.get('site') === demo.siteId,
    );
    await page.getByText('Entrepôt de démonstration', { exact: false }).first().waitFor();
  }

  /**
   * Ouvre une adresse de l'application en manager. Keycloak garde sa session dans le contexte du
   * navigateur : après une première connexion, l'adresse s'ouvre sans passer par l'accueil.
   */
  async function openAsManager(page: Page, path: string): Promise<void> {
    await page.goto(web.origin + path);
    const form = page.locator('#username');
    const signIn = page.getByRole('button', { name: 'Se connecter', exact: true });
    const signedIn = spaceMenu(page, 'Mon espace');
    await signIn.or(signedIn).waitFor();
    if (await signIn.isVisible()) await signIn.click();
    await form.or(signedIn).waitFor();
    if (await form.isVisible()) {
      await form.fill('dev-manager');
      await page.locator('#password').fill('trame-local-only');
      await page.locator('#kc-login').click();
    }
    await page.waitForURL((url) => url.origin === web.origin && url.pathname + url.search === path);
  }

  /** Lance le premier calcul de la semaine, puis attend la relecture de cette génération. */
  async function generateWeek(page: Page): Promise<void> {
    const started = page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' &&
        new URL(response.url()).pathname === '/api/v1/schedule-generations',
    );
    await page.getByRole('button', { name: 'Générer le planning', exact: true }).click();
    const response = await started;
    expect(response.status()).toBe(202);
    const { id } = (await response.json()) as { id: string };
    await page
      .waitForResponse(
        (reread) =>
          reread.request().method() === 'GET' &&
          new URL(reread.url()).pathname === `/api/v1/schedule-generations/${id}`,
        { timeout: 30_000 },
      )
      .catch(async () => {
        throw new Error(
          'UI: ' +
            (await page.locator('body').innerText()) +
            '\nPROCESSUS: ' +
            workers.logs().slice(-4000),
        );
      });
    await page.getByText('Planning proposé.', { exact: true }).waitFor();
  }

  /**
   * Affiche un planning de la semaine. Un planning sans modification ne se recalcule pas (US-094) :
   * seul le premier navigateur le génère, les suivants le relisent.
   */
  async function showGeneratedWeek(page: Page): Promise<void> {
    const start = page.getByRole('button', { name: 'Générer le planning', exact: true });
    await page.locator('.week-grid').or(start).waitFor();
    if (await start.isVisible()) await generateWeek(page);
    await page.locator('.week-grid').waitFor();
  }

  /** Ferme le guide de la première visite : ce parcours porte sur un autre écran. */
  async function declineGuide(page: Page): Promise<void> {
    const guide = page.getByRole('region', { name: 'Guide', exact: true });
    await guide.getByRole('button', { name: 'Non merci' }).click();
    await guide.waitFor({ state: 'detached' });
  }

  /** Le besoin de caristes du samedi matin, dans le panneau ouvert. */
  async function saturdayForkliftStepper(page: Page): Promise<Locator> {
    await page.getByRole('button', { name: 'Besoins', exact: true }).click();
    await page.getByRole('button', { name: /^Samedi \d+/ }).click();
    return page.getByRole('group', { name: /^Cariste, Matin, sam\. \d+$/ });
  }

  /** Une modification est nécessaire pour qu'« Optimiser » soit proposé. */
  async function addOneForklift(page: Page) {
    await page.getByRole('button', { name: 'Modifier le scénario', exact: true }).click();
    const need = await saturdayForkliftStepper(page);
    await need.getByRole('button').last().click();
  }

  /** Lance « Optimiser » depuis le panneau et attend la comparaison, qui s'ouvre d'elle-même. */
  async function optimise(page: Page): Promise<{ beforeId: string; afterId: string }> {
    await page.getByRole('button', { name: 'Optimiser', exact: true }).click();
    await page.waitForURL((url) => url.pathname === '/planning/comparaison', { timeout: 40_000 });
    await page.getByRole('heading', { name: 'Ce qui a changé', exact: true }).waitFor();
    const query = new URL(page.url()).searchParams;
    return { beforeId: query.get('avant') ?? '', afterId: query.get('apres') ?? '' };
  }

  function isWithinWindow(element: Element): boolean {
    const { left, right } = element.getBoundingClientRect();
    return left >= 0 && right <= innerWidth;
  }

  async function overflowsHorizontally(page: Page): Promise<boolean> {
    return page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
  }

  for (const [name, browserType] of [
    ['Chromium', chromium],
    ['Firefox', firefox],
    ['WebKit', webkit],
  ] as const) {
    it(`${name} : lien de la semaine, génération, grille et manque du samedi, accessibilité`, async () => {
      const browser: Browser = await launchTestBrowser(browserType);
      const page = await (await browser.newContext()).newPage();
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      try {
        await openPlanningAsManager(page);
        await showGeneratedWeek(page);

        expect(await page.locator('.week-grid tr.employee-row').count()).toBe(12);
        const facts = page.locator('.week-facts dd');
        expect(await facts.nth(0).innerText()).toMatch(/^50\s*\/\s*51$/);
        expect(await facts.nth(1).innerText()).toMatch(/^98(,0)?\s?%$/);
        // US-071 : le manque du samedi matin est signalé en tête du jour, sur un seul créneau.
        const shortSlots = page.locator('.week-grid thead .day-slots li.short');
        expect(await shortSlots.count()).toBe(1);
        // `has` cherche à l'intérieur de chaque en-tête : sélecteur relatif, sans `.week-grid`.
        const saturday = page.locator('.week-grid thead th', {
          has: page.locator('.day-slots li.short'),
        });
        expect(await saturday.innerText()).toContain('Sam');
        expect(await shortSlots.locator('.visually-hidden').innerText()).toMatch(
          /^Matin : \d+ places pourvues sur \d+, 1 manquante$/,
        );
        await page.getByRole('button', { name: 'Voir les règles appliquées', exact: true }).click();
        await page
          .getByText('Repos quotidien d’au moins 11 h consécutives', { exact: false })
          .waitFor();
        await noViolations(page);
        await page.emulateMedia({ colorScheme: 'dark' });
        await noViolations(page);

        await page.getByRole('button', { name: 'Par poste', exact: true }).click();
        const understaffed = page.locator('.coverage-table tr.understaffed');
        // `count` n'attend pas : la vue Par poste s'affiche au rendu qui suit le clic.
        await understaffed.first().waitFor();
        expect(await understaffed.count()).toBe(1);
        expect(await understaffed.locator('td').allInnerTexts()).toEqual([
          expect.stringMatching(/^Samedi \d+$/),
          'Matin',
          'Cariste',
          '2 / 3 · 1 manquant',
        ]);
        await noViolations(page);
        expect(errors).toEqual([]);
      } finally {
        await browser.close();
      }
    }, 90_000);
  }

  for (const [name, browserType] of [
    ['Chromium', chromium],
    ['Firefox', firefox],
    ['WebKit', webkit],
  ] as const) {
    it(`${name} : déclarer une absence, changer un créneau, puis tout rétablir (US-094)`, async () => {
      const browser: Browser = await launchTestBrowser(browserType);
      const page = await (await browser.newContext()).newPage();
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      try {
        await openPlanningAsManager(page);
        await showGeneratedWeek(page);
        await page.getByRole('button', { name: 'Modifier le scénario', exact: true }).click();
        const modifications = page.locator('.scenario-modifications li');
        const declare = page.getByRole('button', { name: 'Déclarer l’absence', exact: true });
        await declare.waitFor();
        await noViolations(page);

        await page.getByLabel('Salarié', { exact: true }).selectOption({ label: 'Yanis Morel' });
        await page.getByLabel('Journées entières', { exact: true }).uncheck();
        await page.getByLabel('Jusqu’à', { exact: true }).fill('09:30');
        await declare.press('Enter');
        await modifications
          .getByText(/^Yanis Morel, absence le lun\. \d+, de 06:00 à 09:30$/)
          .waitFor();

        await page.getByRole('button', { name: 'Créneaux', exact: true }).click();
        const morning = page.getByRole('group', { name: 'Matin', exact: true });
        const save = morning.getByRole('button', { name: 'Enregistrer les horaires', exact: true });
        await morning.getByLabel('Début de la pause', { exact: true }).fill('05:00');
        await morning.getByText('La pause doit tomber pendant le créneau.').waitFor();
        await noViolations(page);
        await morning.getByLabel('Début de la pause', { exact: true }).fill('09:30');
        await save.press('Enter');
        await modifications.getByText(/^Matin : pause 20 min à .+ → 20 min à 09:30$/).waitFor();
        expect(await modifications.count()).toBe(2);

        await page.setViewportSize({ width: 320, height: 720 });
        const tabs = page.getByRole('group', { name: 'Données à modifier', exact: true });
        for (const tab of ['Absences', 'Besoins', 'Créneaux', 'Règles']) {
          await tabs.getByRole('button', { name: tab, exact: true }).click();
          expect(await overflowsHorizontally(page)).toBe(false);
          await noViolations(page);
        }

        // Les modifications ont survécu au rechargement ; les rétablir rend la semaine aux autres tests.
        await page.setViewportSize({ width: 1280, height: 900 });
        await page.reload();
        await page.getByText('avant vos 2 modifications.', { exact: false }).waitFor();
        await page.getByRole('button', { name: 'Modifier le scénario', exact: true }).click();
        await page.getByRole('button', { name: /^Rétablir : Yanis Morel/ }).click();
        await page.getByText('1 modification depuis le calcul de', { exact: false }).waitFor();
        await page.getByRole('button', { name: /^Rétablir : Matin/ }).click();
        await page.getByText('Aucune modification depuis le calcul de', { exact: false }).waitFor();
        expect(errors).toEqual([]);
      } finally {
        await browser.close();
      }
    });

    it(`${name} : modifier un besoin, optimiser, puis comparer, accessibilité (US-094, US-095)`, async () => {
      const browser: Browser = await launchTestBrowser(browserType);
      const page = await (await browser.newContext()).newPage();
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      try {
        await openPlanningAsManager(page);
        await showGeneratedWeek(page);
        const opener = page.getByRole('button', { name: 'Modifier le scénario', exact: true });
        const run = page.getByRole('button', { name: 'Optimiser', exact: true });
        await opener.press('Enter');
        await page.getByText('Aucune modification depuis le calcul de', { exact: false }).waitFor();
        expect(await run.isDisabled()).toBe(true);
        await page.keyboard.press('Escape');
        expect(await opener.evaluate((button) => button === document.activeElement)).toBe(true);

        await opener.press('Enter');
        const forklift = await saturdayForkliftStepper(page);
        await forklift.getByRole('button', { name: 'Retirer une personne', exact: true }).click();
        const modification = page.getByText(/^Cariste, sam\. \d+ matin : 3 → 2$/);
        await modification.waitFor();
        await noViolations(page);
        await page.emulateMedia({ colorScheme: 'dark' });
        await noViolations(page);
        await page.emulateMedia({ colorScheme: 'light' });

        // La modification est enregistrée côté API : un rechargement la retrouve.
        await openAsManager(page, new URL(page.url()).pathname + new URL(page.url()).search);
        await page.getByText('À recalculer.', { exact: false }).waitFor();

        await page.setViewportSize({ width: 320, height: 900 });
        await opener.click();
        await page.getByRole('button', { name: 'Règles', exact: true }).click();
        await page.getByRole('group', { name: 'Repos entre deux journées', exact: true }).waitFor();
        expect(await overflowsHorizontally(page)).toBe(false);
        await noViolations(page);
        expect(await run.isEnabled()).toBe(true);
        await page.setViewportSize({ width: 1280, height: 900 });

        const { beforeId, afterId } = await optimise(page);
        expect(await page.locator('.comparison-headline').innerText()).toContain(
          'Aucune affectation ne change.',
        );
        expect(await page.locator('.comparison-summary').innerText()).toBe('1 donnée diffère');
        const query = new URLSearchParams({ site: demo.siteId, semaine: demo.weekStartsOn });
        await openAsManager(page, `/planning?${query.toString()}`);
        await page.locator('.week-grid').waitFor();

        const before = page.getByRole('button', { name: 'Avant', exact: true });
        const after = page.getByRole('button', { name: 'Après', exact: true });
        expect(await after.getAttribute('aria-pressed')).toBe('true');
        await before.press('Space');
        await page.getByRole('button', { name: 'Avant', exact: true, pressed: true }).waitFor();
        await noViolations(page);
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await page.setViewportSize({ width: 320, height: 900 });
        await page.locator('.day-switch').waitFor();
        await after.click();
        await page.getByRole('button', { name: 'Après', exact: true, pressed: true }).waitFor();
        expect(await overflowsHorizontally(page)).toBe(false);
        await page.setViewportSize({ width: 1280, height: 900 });

        const compared = new URLSearchParams({ avant: beforeId, apres: afterId });
        const link = page.getByRole('link', { name: 'Voir ce qui a changé', exact: true });
        expect(await link.getAttribute('href')).toBe(
          `/planning/comparaison?${compared.toString()}`,
        );
        await link.click();
        await page.waitForURL(
          (url) => url.pathname + url.search === `/planning/comparaison?${compared.toString()}`,
        );
        await page.getByRole('heading', { name: 'Ce qui a changé', exact: true }).waitFor();
        expect(await page.locator('.comparison-versions').innerText()).toMatch(
          /lancé au plus près du planning d’avant$/,
        );
        await page.getByRole('heading', { name: 'Preuve du calcul', exact: true }).waitFor();
        await page
          .getByRole('heading', { name: 'Couverture de la semaine', exact: true })
          .waitFor();
        await noViolations(page);
        await page.emulateMedia({ colorScheme: 'dark' });
        await noViolations(page);
        await page.setViewportSize({ width: 320, height: 900 });
        expect(await overflowsHorizontally(page)).toBe(false);

        // Une génération inconnue : le même message qu'une génération d'un autre espace.
        const unknown = new URLSearchParams({ avant: beforeId, apres: randomUUID() });
        await openAsManager(page, `/planning/comparaison?${unknown.toString()}`);
        await page.getByRole('heading', { name: 'Comparaison introuvable', exact: true }).waitFor();
        await noViolations(page);

        // Le navigateur suivant retrouve le besoin de départ.
        await page.setViewportSize({ width: 1280, height: 900 });
        await openAsManager(page, `/planning?${query.toString()}`);
        await opener.click();
        const restored = await saturdayForkliftStepper(page);
        await restored.getByRole('button', { name: 'Ajouter une personne', exact: true }).click();
        await page.getByText(/^Cariste, sam\. \d+ matin : 2 → 3$/).waitFor();
        await optimise(page);
        expect(errors).toEqual([]);
      } finally {
        await browser.close();
      }
    }, 180_000);
  }

  it('ouvre le planning depuis la navigation mobile et montre la vue Jour par défaut', async () => {
    const browser = await launchTestBrowser(chromium);
    const context = await browser.newContext({ viewport: { width: 375, height: 900 } });
    const page = await context.newPage();
    try {
      await page.goto(web.origin);
      await page.getByRole('heading', { name: 'Une semaine type', exact: true }).waitFor();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
      await login(page, 'manager');
      const loadedSites = page.waitForResponse(
        (response) => new URL(response.url()).pathname === '/api/v1/sites',
      );
      await page.getByRole('link', { name: 'Planning', exact: true }).click();
      expect((await loadedSites).status()).toBe(200);
      const site = page.getByRole('combobox', { name: 'Site', exact: true });
      await site.waitFor({ timeout: 8000 }).catch(async () => {
        throw new Error('Choix du site indisponible : ' + (await page.locator('body').innerText()));
      });
      expect(await site.inputValue()).toBe(demo.siteId);
      await page.getByLabel('Jour de la semaine').fill(demo.weekStartsOn);
      await noViolations(page);
      await page.getByRole('button', { name: 'Ouvrir la semaine' }).click();
      await page.waitForURL(
        (url) =>
          url.searchParams.get('site') === demo.siteId &&
          url.searchParams.get('semaine') === demo.weekStartsOn,
      );
      await showGeneratedWeek(page);

      // Écran étroit : la vue Jour est imposée, le choix Semaine n'est pas proposé.
      expect(await page.getByRole('button', { name: 'Semaine', exact: true }).count()).toBe(0);
      expect(await page.locator('.week-grid thead th').count()).toBe(3);
      await noViolations(page);
      await page.getByRole('link', { name: 'Trame, accueil', exact: true }).click();
      await page.waitForURL((url) => url.pathname === '/planning' && url.search === '');
      await site.waitFor();
    } finally {
      await browser.close();
    }
  }, 60_000);

  it('interrompt puis reprend le suivi sans créer de nouveau calcul', async () => {
    const browser = await launchTestBrowser(chromium);
    const context = await browser.newContext();
    const page = await context.newPage();
    try {
      await login(page, 'manager');
      let interrupted = false;
      await page.route('**/api/v1/diagnostics/solver-runs/*/events', async (route) => {
        if (interrupted) {
          await route.continue();
        } else {
          interrupted = true;
          await route.abort();
        }
      });
      const creations: string[] = [];
      page.on('request', (request) => {
        if (request.method() === 'POST' && request.url().endsWith('/solver-runs'))
          creations.push(request.url());
      });
      await page.getByRole('button', { name: 'Tester le moteur', exact: true }).click();
      await page.getByText('Le suivi a été interrompu', { exact: true }).waitFor();
      await page.getByRole('button', { name: 'Reprendre le suivi', exact: true }).click();
      await page
        .getByRole('heading', { name: 'Les trois tâches ont été affectées.', exact: true })
        .waitFor({ timeout: 20_000 })
        .catch(async () => {
          throw new Error(
            'UI: ' +
              (await page.locator('body').innerText()) +
              '\nPROCESSUS: ' +
              workers.logs().slice(-4000),
          );
        });
      expect(creations).toHaveLength(1);
    } finally {
      await browser.close();
    }
  }, 60_000);
  it('refuse le test à l’employé et reste utilisable à 320 pixels', async () => {
    const browser = await launchTestBrowser(chromium);
    const context = await browser.newContext({ viewport: { width: 320, height: 900 } });
    const page = await context.newPage();
    try {
      await login(page, 'employee');
      await page.getByText('Vous n’avez pas accès à ce diagnostic', { exact: true }).waitFor();
      expect(
        await page.getByRole('button', { name: 'Tester le moteur', exact: true }).count(),
      ).toBe(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(
        false,
      );
      await noViolations(page);
    } finally {
      await browser.close();
    }
  });
  it('ferme la session expirée puis retrouve le même calcul après reconnexion', async () => {
    const browser = await launchTestBrowser(chromium);
    const context = await browser.newContext();
    const page = await context.newPage();
    try {
      await page.clock.install();
      await login(page, 'manager');
      const creations: string[] = [];
      page.on('request', (request) => {
        if (request.method() === 'POST' && request.url().endsWith('/solver-runs'))
          creations.push(request.url());
      });
      await page.getByRole('button', { name: 'Tester le moteur', exact: true }).click();
      await page
        .getByRole('heading', { name: 'Les trois tâches ont été affectées.', exact: true })
        .waitFor({ timeout: 20_000 });
      await page.clock.fastForward(6 * 60 * 1000);
      await page.getByText('Votre session a expiré', { exact: true }).waitFor();
      // L'accueil ne garde que sa maquette annoncée : aucun tableau ni titre du calcul ne reste.
      expect(await page.getByRole('table').count()).toBe(1);
      expect(await page.getByRole('table', { name: /^Maquette/ }).count()).toBe(1);
      expect(
        await page
          .getByRole('heading', { name: 'Les trois tâches ont été affectées.', exact: true })
          .count(),
      ).toBe(0);
      await page.getByRole('button', { name: 'Se connecter', exact: true }).click();
      await page
        .getByRole('heading', { name: 'Les trois tâches ont été affectées.', exact: true })
        .waitFor({ timeout: 20_000 });
      expect(creations).toHaveLength(1);
    } finally {
      await browser.close();
    }
  }, 60_000);
  it('ne révèle pas un job étranger injecté dans le marque-page du navigateur', async () => {
    const foreignId = '0190f0a0-0000-7000-8000-000000000099';
    await queryDatabase(
      databaseUrl,
      "INSERT INTO scheduling.diagnostic_runs (id,organization_id,idempotency_key,status,created_at) VALUES ('0190f0a0-0000-7000-8000-000000000099','0190f0a0-0000-7000-8000-00000000000b','foreign-web-proof','QUEUED','2026-11-05T10:00:00Z')",
    );
    const browser = await launchTestBrowser(chromium);
    const context = await browser.newContext();
    const page = await context.newPage();
    try {
      await login(page, 'manager');
      await page.getByRole('button', { name: 'Tester le moteur', exact: true }).click();
      await page
        .getByRole('heading', { name: 'Les trois tâches ont été affectées.', exact: true })
        .waitFor({ timeout: 20_000 });
      await page.evaluate((id) => {
        const key = Object.keys(sessionStorage).find((key) => key.startsWith('trame.diagnostic.'));
        if (key === undefined) throw new Error('Marque-page de test absent');
        const bookmark = JSON.parse(sessionStorage.getItem(key) ?? '{}');
        bookmark.runId = id;
        sessionStorage.setItem(key, JSON.stringify(bookmark));
      }, foreignId);
      await page.reload();
      await page.getByText('Diagnostic introuvable', { exact: true }).waitFor({ timeout: 15_000 });
      expect(await page.getByRole('table').count()).toBe(0);
    } finally {
      await browser.close();
    }
  }, 60_000);
});
