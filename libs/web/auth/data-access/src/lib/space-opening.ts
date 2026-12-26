import type { DemoVisit } from './demo-visit';
import type { LastSpace } from './last-space';
import type { WebSession } from './session';

export interface SpaceOpening {
  session: WebSession;
  demo: DemoVisit;
  lastSpace: LastSpace;
  /** Keycloak vient de répondre : lui redemander la même chose tournerait en boucle. */
  isSignInReturn: boolean;
  /** Retient la page à rouvrir, juste avant la redirection. */
  beforeLeaving: () => void;
}

/**
 * Au chargement de la page : rouvre le dernier espace choisi dans ce navigateur (ADR-0043).
 * `leaving` : la page part vers Keycloak, il n'y a rien à afficher.
 */
export async function openLastSpace(opening: SpaceOpening): Promise<'opened' | 'leaving'> {
  const { session, demo, lastSpace } = opening;
  await session.initialize();
  if (session.status() === 'authenticated') {
    lastSpace.remember('compte');
    return 'opened';
  }
  const space = lastSpace.read();
  if (space === 'compte' && session.status() === 'anonymous') {
    if (opening.isSignInReturn) {
      session.expire();
    } else {
      opening.beforeLeaving();
      if (await session.reconnect()) return 'leaving';
    }
  }
  const opensDemo = space === undefined || space === 'demo';
  await (opensDemo ? demo.restore() : demo.lookUp());
  return 'opened';
}
