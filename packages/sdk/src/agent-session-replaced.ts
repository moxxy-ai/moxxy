import { AGENT_CONNECTION_PLUGIN_ID } from './agent-step.js';
import type { MoxxyEvent } from './events.js';

/**
 * Recorded under `AGENT_CONNECTION_PLUGIN_ID` when the agent of an agent connection goes on in a
 * new session of its own although the conversation already has turns, so every surface says why.
 */
export const AGENT_SESSION_REPLACED_SUBTYPE = 'session_replaced';

/** The question an agent connection asks when the agent's session can be neither opened nor called gone. */
export const SESSION_QUESTION_ID = 'moxxy-agent-session';

/** The sentence such an event has for the person. */
export function agentSessionReplacedNotice(event: MoxxyEvent): string | undefined {
  if (event.type !== 'plugin_event' || event.pluginId !== AGENT_CONNECTION_PLUGIN_ID || event.subtype !== AGENT_SESSION_REPLACED_SUBTYPE) return undefined;
  const notice = (event.payload as { notice?: unknown } | null)?.notice;
  return typeof notice === 'string' && notice !== '' ? notice : undefined;
}
