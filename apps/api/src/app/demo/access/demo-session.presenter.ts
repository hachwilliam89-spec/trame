import type { DemoSessionV1 } from '@trame/shared/contracts';
import type { DemoSession } from './demo-sessions';

export function toDemoSessionV1(session: DemoSession): DemoSessionV1 {
  return {
    siteId: session.siteId,
    weekStartsOn: session.weekStartsOn.toString(),
    expiresAt: session.expiresAt.toString(),
  };
}
