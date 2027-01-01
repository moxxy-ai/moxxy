import type { MoxxyEvent } from './events.js';
import { asPluginId } from './ids.js';

/**
 * Where an agent connection keeps the vendor agent's session in the log. The
 * `agentStep` contract itself is part of the provider types (`provider.ts`).
 */

export const AGENT_CONNECTION_PLUGIN_ID = asPluginId('@moxxy/agent-connection');
export const AGENT_SESSION_SUBTYPE = 'agent_session';
/** The state of the agent's own goal (Claude `/goal`, Codex `thread/goal`), recorded after its turn. */
export const AGENT_GOAL_SUBTYPE = 'goal_status';
/** Where goal mode records its run; `goal_completed` is the goal met. */
export const GOAL_MODE_PLUGIN_ID = asPluginId('@moxxy/mode-goal');

/** Whether an event says the goal is met (goal mode's verdict, for Moxxy's own goal and an agent's alike). */
export function isGoalMetEvent(event: MoxxyEvent): boolean {
  return event.type === 'plugin_event' && event.pluginId === GOAL_MODE_PLUGIN_ID && event.subtype === 'goal_completed';
}

/** Where plan mode records its run; `plan_completed` is a plan handed over, its text in the message right after. */
export const PLAN_MODE_PLUGIN_ID = asPluginId('@moxxy/mode-plan');

/** Whether an event says a plan is on the plan card, Moxxy's own and an agent's alike. */
export function isPlanHandedOverEvent(event: MoxxyEvent): boolean {
  return event.type === 'plugin_event' && event.pluginId === PLAN_MODE_PLUGIN_ID && event.subtype === 'plan_completed';
}

/** Where subagents are recorded, the agent's own as well as Moxxy's (`@moxxy/core` writes the same envelope). */
export const SUBAGENTS_PLUGIN_ID = asPluginId('@moxxy/subagents');

/** The agent session to resume for this provider: the last one recorded, if any. */
export function agentSessionFromEvents(events: ReadonlyArray<MoxxyEvent>, provider: string): string | undefined {
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const event = events[i];
    const sessionId = event && recordedAgentSession(event, provider);
    if (sessionId !== undefined) return sessionId;
  }
  return undefined;
}

/** The session of this provider's agent an event records, if it records one. */
export function recordedAgentSession(event: MoxxyEvent, provider: string): string | undefined {
  if (event.type !== 'plugin_event' || event.pluginId !== AGENT_CONNECTION_PLUGIN_ID || event.subtype !== AGENT_SESSION_SUBTYPE) return undefined;
  const payload = event.payload as { provider?: unknown; sessionId?: unknown } | null;
  return payload && payload.provider === provider && typeof payload.sessionId === 'string' ? payload.sessionId : undefined;
}
