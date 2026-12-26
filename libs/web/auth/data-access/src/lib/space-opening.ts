import type { DemoVisit } from './demo-visit';
import type { LastSpace, Space } from './last-space';
import type { WebSession } from './session';

export interface SpaceOpening {
  session: WebSession;
  demo: DemoVisit;
  lastSpace: LastSpace;
  /** Keycloak vient de répondre : lui redemander la même chose tournerait en boucle. */
  isSignInReturn: boolean;
  /** La page pose une question au visiteur : elle reste, et ne fait que chercher sa démonstration. */
  asksVisitor: boolean;
  /** Retient la page à rouvrir, juste avant la redirection. */
  beforeLeaving: () => void;
}

const SPACES_OPENING_DEMO: readonly (Space | undefined)[] = [undefined, 'demo', 'demo-compte'];

/**
 * Au chargement de la page : rouvre le dernier espace choisi dans ce navigateur (ADR-0043).
 * `leaving` : la page part vers Keycloak, il n'y a rien à afficher.
 */
export async function openLastSpace(opening: SpaceOpening): Promise<'opened' | 'leaving'> {
  const { session, demo, lastSpace } = opening;
  await session.initialize();
  if (opening.asksVisitor) {
    await demo.lookUp();
    return 'opened';
  }
  const space = lastSpace.read();
  if (session.status() === 'authenticated') {
    if (space === 'sortie' && (await closeAccount(opening))) return 'leaving';
    lastSpace.remember('compte');
    return 'opened';
  }
  if (session.status() === 'anonymous' && (await leaveForAccount(opening, space))) {
    return 'leaving';
  }
  await (SPACES_OPENING_DEMO.includes(space) ? demo.restore() : demo.lookUp());
  return 'opened';
}

/** Vrai si la page part demander à Keycloak la session du compte. */
async function leaveForAccount(opening: SpaceOpening, space: Space | undefined): Promise<boolean> {
  const { session, lastSpace } = opening;
  if (space !== 'compte' && space !== 'sortie') return false;
  if (!opening.isSignInReturn) {
    // La sortie part de la démonstration : son adresse n'est pas à rouvrir.
    if (space === 'compte') opening.beforeLeaving();
    return session.reconnect();
  }
  // Keycloak ne connaît plus la session : c'est une expiration, ou la sortie demandée.
  if (space === 'compte') session.expire();
  else lastSpace.remember('accueil');
  return false;
}

/** Seconde moitié d'une déconnexion demandée depuis la démonstration, qui n'a pas les jetons. */
async function closeAccount({ session, lastSpace }: SpaceOpening): Promise<boolean> {
  lastSpace.remember('accueil');
  try {
    await session.logout();
    return true;
  } catch {
    return false;
  }
}
