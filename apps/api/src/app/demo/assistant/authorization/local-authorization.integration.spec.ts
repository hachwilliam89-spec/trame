import { FixedClock } from '@trame/platform/clock';
import { AssistantClient } from '../../../../testing/assistant-client';
import { DemoTestApp } from '../../../../testing/demo-app';

const ORIGIN = 'http://localhost:4200';

/** Dans son propre fichier : l'environnement est lu une seule fois, à l'import de l'application. */
describe('autorisation d’un assistant sur un poste de développement (#168)', () => {
  let demo: DemoTestApp;

  beforeAll(async () => {
    demo = await DemoTestApp.start(new FixedClock('2026-12-24T10:00:00Z'), { DEMO_ORIGIN: ORIGIN });
  }, 120_000);

  afterAll(async () => {
    await demo?.stop();
  });

  it('ouvre la page en HTTP, où un cookie `Secure` serait refusé', async () => {
    const { page } = await new AssistantClient(demo.app).start({
      resource: `${ORIGIN}/api/v1/mcp`,
    });

    expect(page).toMatch(/^\/autoriser\/[\w-]{21,}$/);
  });
});
