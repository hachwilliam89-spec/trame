import type { AssistantChanges } from './assistant-changes';
import type { ReadAssistantConstraints } from './read-assistant-constraints';
import type { ReadAssistantContext } from './read-assistant-context';
import type { ReadAssistantCoverage } from './read-assistant-coverage';
import type { ReadAssistantPlanning } from './read-assistant-planning';

/** Ce que fait chaque outil du serveur MCP. */
export class AssistantTools {
  constructor(
    readonly context: ReadAssistantContext,
    readonly planning: ReadAssistantPlanning,
    readonly coverage: ReadAssistantCoverage,
    readonly constraints: ReadAssistantConstraints,
    readonly changes: AssistantChanges,
  ) {}
}
